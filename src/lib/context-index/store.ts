import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  withActiveWorkspaceDb,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import {
  accounts,
  activities,
  contextChunks,
  contextSources,
  deployments,
  useCases,
} from "@/db/schema";
import { aiConfig } from "../ai/config";
import { embeddingIdentity, embedTexts } from "../ai/embeddings";
import { getExtensions } from "../extensions/registry";
import { lockRepositoryAccess } from "../github-app";
import { repoKey, type SourceDocument } from "./adapters";
import { chunkDocument, deploymentDocument } from "./documents";
import { contextAdapters, githubDocs, RepoNotInstalledError } from "./sources";

export const indexedSources = ["github", "markdown", "deployment"];

type Database = WorkspaceDb;
type Executor =
  Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function removeIndexedCallSummary(
  db: Executor,
  activityId: string,
) {
  const removed = await db
    .delete(contextChunks)
    .where(
      and(
        eq(contextChunks.source, "meeting"),
        eq(contextChunks.sourceId, activityId),
      ),
    );
  return Boolean(removed.rowCount);
}

export async function indexCallSummary(
  db: Executor,
  activity: Pick<
    typeof activities.$inferSelect,
    "id" | "workspaceId" | "accountId" | "useCaseId" | "summary"
  >,
) {
  const { id: sourceId, workspaceId, accountId, useCaseId, summary } = activity;
  const [title, ...body] = summary.split("\n\n");
  const sourceUrl = `/accounts/${accountId}?tab=activity`;
  const chunks = body.length
    ? chunkDocument({ sourceId, sourceUrl, title, text: body.join("\n\n") })
    : [title];
  if (!chunks.length) return;
  const { model, vectors } = await embedTexts(chunks);
  await db.insert(contextChunks).values(
    chunks.map((content, chunkIndex) => ({
      workspaceId,
      accountId,
      useCaseId,
      source: "meeting",
      sourceId,
      sourceUrl,
      content,
      chunkIndex,
      embedding: vectors[chunkIndex],
      embeddingModel: vectors[chunkIndex] ? model : null,
    })),
  );
}

type Unit = {
  source: "github" | "markdown" | "deployment";
  key: string;
  useCaseId: string | null;
  /** The installation that a repository was read through. */
  connectionId?: string | null;
  load: () => Promise<SourceDocument[]>;
};

// Chunks are grouped by repository for GitHub and by document otherwise.
function unitId(source: string, sourceId: string) {
  return `${source} ${source === "github" ? sourceId.split(":")[0] : sourceId}`;
}

async function listUnits(
  db: Executor,
  account: { id: string; name: string; workspaceId: string },
) {
  const sources = await db
    .select({ url: contextSources.url })
    .from(contextSources)
    .where(eq(contextSources.accountId, account.id));
  const projects = await db
    .select()
    .from(useCases)
    .where(eq(useCases.accountId, account.id))
    .orderBy(asc(useCases.title), asc(useCases.id));
  const topology = await db
    .select()
    .from(deployments)
    .where(eq(deployments.accountId, account.id));

  const adapters = contextAdapters();
  const units = new Map<string, Unit>();
  const add = (unit: Unit) => units.set(unitId(unit.source, unit.key), unit);
  const repos = new Map<string, string[]>();
  for (const { id, repoUrl } of projects) {
    const repo = repoUrl && repoKey(repoUrl);
    if (repo) repos.set(repo, [...(repos.get(repo) ?? []), id]);
  }
  for (const { url } of sources) {
    const repo = repoKey(url);
    if (repo) repos.set(repo, repos.get(repo) ?? []);
    else
      add({
        source: "markdown",
        key: url,
        useCaseId: null,
        load: async () => [await adapters.markdown.getDocument(url)],
      });
  }
  for (const [repo, linked] of repos) {
    const unit: Unit = {
      source: "github",
      key: repo,
      useCaseId: linked.length === 1 ? linked[0] : null,
      load: async () => {
        const { adapter, connectionId } = await githubDocs(
          account.workspaceId,
          repo,
        );
        unit.connectionId = connectionId;
        return adapter.listDocs(repo);
      },
    };
    add(unit);
  }
  for (const deployment of topology)
    add({
      source: "deployment",
      key: deployment.id,
      useCaseId: null,
      load: async () => [
        deploymentDocument(
          deployment,
          account.name,
          projects.filter((item) => item.deploymentId === deployment.id),
        ),
      ],
    });
  return units;
}

function listChunks(db: Executor, accountId: string) {
  return db
    .select({
      id: contextChunks.id,
      source: contextChunks.source,
      sourceId: contextChunks.sourceId,
      sourceUrl: contextChunks.sourceUrl,
      useCaseId: contextChunks.useCaseId,
      connectionId: contextChunks.connectionId,
      content: contextChunks.content,
    })
    .from(contextChunks)
    .where(
      and(
        eq(contextChunks.accountId, accountId),
        inArray(contextChunks.source, indexedSources),
      ),
    )
    .orderBy(asc(contextChunks.chunkIndex));
}

type Indexed = {
  unit: Unit;
  document: SourceDocument;
  chunks: string[];
  embedded?: Awaited<ReturnType<typeof embedTexts>>;
};

function isCurrent(
  rows: Awaited<ReturnType<typeof listChunks>>,
  { unit, document, chunks }: Indexed,
) {
  return (
    rows.length === chunks.length &&
    rows.every(
      (row, index) =>
        row.content === chunks[index] &&
        row.sourceUrl === document.sourceUrl &&
        row.useCaseId === unit.useCaseId &&
        row.connectionId === (unit.connectionId ?? null),
    )
  );
}

export type IndexResult = {
  documents: number;
  errors: { source: string; message: string }[];
};

// Embeds chunks from any source that the current model has not, such as after
// switching providers or while the model server was down.
async function refreshEmbeddings(accountId: string) {
  return withActiveWorkspaceDb(async (db) => {
    const config = await aiConfig();
    const resolved = await getExtensions().ai.resolveConfig(
      config.workspaceId ?? "",
      config,
    );
    const model = embeddingIdentity(resolved);
    if (!model) return;
    const stale = await db
      .select({ id: contextChunks.id, content: contextChunks.content })
      .from(contextChunks)
      .where(
        and(
          eq(contextChunks.accountId, accountId),
          sql`${contextChunks.embeddingModel} is distinct from ${model}`,
        ),
      );
    if (!stale.length) return;
    const embedded = await embedTexts(stale.map((row) => row.content));
    for (const [index, { id }] of stale.entries()) {
      const embedding = embedded.vectors[index];
      if (embedding)
        await db
          .update(contextChunks)
          .set({ embedding, embeddingModel: embedded.model })
          .where(eq(contextChunks.id, id));
    }
  });
}

export async function indexAccount(accountId: string): Promise<IndexResult> {
  return withActiveWorkspaceDb(async (db) => {
    const result: IndexResult = { documents: 0, errors: [] };
    const [account] = await db
      .select({
        id: accounts.id,
        name: accounts.name,
        workspaceId: accounts.workspaceId,
      })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)));
    if (!account) return result;

    const existing = await listChunks(db, accountId);
    const loaded = new Set<string>();
    const revoked = new Set<string>();
    const documents: Indexed[] = [];
    for (const [id, unit] of await listUnits(db, account)) {
      try {
        for (const document of await unit.load()) {
          const item: Indexed = {
            unit,
            document,
            chunks: chunkDocument(document),
          };
          const rows = existing.filter(
            (row) =>
              row.source === unit.source && row.sourceId === document.sourceId,
          );
          if (!isCurrent(rows, item))
            item.embedded = await embedTexts(item.chunks);
          documents.push(item);
        }
        loaded.add(id);
      } catch (cause) {
        // The previous copy of a source that fails to load is kept, unless it
        // was read through an installation that no longer includes it.
        if (cause instanceof RepoNotInstalledError) revoked.add(id);
        result.errors.push({
          source: unit.key,
          message: cause instanceof Error ? cause.message : "Could not load.",
        });
      }
    }

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`context:${accountId}`}, 0))`,
      );
      // Access may be revoked while sources load. Locked before any delete, so
      // that revoking cannot deadlock with this transaction.
      if (
        documents.some(({ unit }) => unit.connectionId) ||
        existing.some((row) => row.connectionId)
      )
        await lockRepositoryAccess(tx);
      const checked = new Set<string>();
      const denied = new Set<string>();
      for (const { unit } of documents) {
        const id = unitId(unit.source, unit.key);
        // Includes sources that failed partway, whose documents are written too.
        if (!unit.connectionId || checked.has(id)) continue;
        checked.add(id);
        try {
          const access = await githubDocs(account.workspaceId, unit.key);
          if (access.connectionId !== unit.connectionId)
            throw new RepoNotInstalledError(unit.key);
          continue;
        } catch (cause) {
          if (cause instanceof RepoNotInstalledError) revoked.add(id);
          result.errors.push({
            source: unit.key,
            message: cause instanceof Error ? cause.message : "Could not load.",
          });
        }
        denied.add(id);
        loaded.delete(id);
      }
      // Sources may have been removed while they were loading.
      const units = await listUnits(tx, account);
      const rows = await listChunks(tx, accountId);
      const stale = new Set(
        rows
          .filter((row) => !units.has(unitId(row.source, row.sourceId)))
          .map((row) => row.id),
      );
      const inserts: (typeof contextChunks.$inferInsert)[] = [];
      const seen = new Set<string>();
      for (const item of documents) {
        const { unit, document, chunks, embedded } = item;
        const id = unitId(unit.source, unit.key);
        if (!units.has(id) || denied.has(id)) continue;
        seen.add(`${unit.source} ${document.sourceId}`);
        result.documents++;
        const current = rows.filter(
          (row) =>
            row.source === unit.source && row.sourceId === document.sourceId,
        );
        if (isCurrent(current, item)) continue;
        for (const row of current) stale.add(row.id);
        inserts.push(
          ...chunks.map((content, chunkIndex) => ({
            workspaceId: account.workspaceId,
            accountId,
            useCaseId: unit.useCaseId,
            connectionId: unit.connectionId,
            source: unit.source,
            sourceId: document.sourceId,
            sourceUrl: document.sourceUrl,
            chunkIndex,
            content,
            embedding: embedded?.vectors[chunkIndex] ?? null,
            embeddingModel: embedded?.vectors[chunkIndex]
              ? embedded.model
              : null,
          })),
        );
      }
      // Files that disappeared from a repository that loaded successfully.
      for (const row of rows)
        if (row.connectionId && revoked.has(unitId(row.source, row.sourceId)))
          stale.add(row.id);
        else if (
          loaded.has(unitId(row.source, row.sourceId)) &&
          !seen.has(`${row.source} ${row.sourceId}`)
        )
          stale.add(row.id);
      if (stale.size)
        await tx
          .delete(contextChunks)
          .where(inArray(contextChunks.id, [...stale]));
      for (let start = 0; start < inserts.length; start += 500)
        await tx
          .insert(contextChunks)
          .values(inserts.slice(start, start + 500));
    });
    await refreshEmbeddings(accountId);
    return result;
  });
}

// One transaction per account, so that the locks taken while writing one are
// released before the next is locked.
export async function indexAllAccounts(
  workspaceId?: string,
): Promise<IndexResult> {
  const scoped = <T>(fn: (db: WorkspaceDb) => Promise<T>) =>
    workspaceId ? withWorkspaceDb(workspaceId, fn) : withActiveWorkspaceDb(fn);
  const total: IndexResult = { documents: 0, errors: [] };
  const active = await scoped((db) =>
    db
      .select({ id: accounts.id })
      .from(accounts)
      .where(isNull(accounts.archivedAt)),
  );
  for (const { id } of active) {
    const result = await scoped(() => indexAccount(id));
    total.documents += result.documents;
    total.errors.push(...result.errors);
  }
  return total;
}

export async function listContextSources(accountId: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [sources, indexed] = await Promise.all([
      db
        .select({ id: contextSources.id, url: contextSources.url })
        .from(contextSources)
        .where(eq(contextSources.accountId, accountId))
        .orderBy(asc(contextSources.url)),
      db
        .select({ source: contextChunks.source, chunks: count() })
        .from(contextChunks)
        .where(
          and(
            eq(contextChunks.accountId, accountId),
            inArray(contextChunks.source, [...indexedSources, "meeting"]),
          ),
        )
        .groupBy(contextChunks.source)
        .orderBy(asc(contextChunks.source)),
    ]);
    return { sources, indexed };
  });
}

export async function addContextSource(accountId: string, url: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [account] = await db
      .select({ workspaceId: accounts.workspaceId })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)));
    if (!account) return false;
    await db
      .insert(contextSources)
      .values({ accountId, url, workspaceId: account.workspaceId })
      .onConflictDoNothing();
    return true;
  });
}

export async function removeContextSource(accountId: string, id: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`context:${accountId}`}, 0))`,
      );
      const [removed] = await tx
        .delete(contextSources)
        .where(
          and(
            eq(contextSources.id, id),
            eq(contextSources.accountId, accountId),
          ),
        )
        .returning();
      if (!removed) return false;
      const [account] = await tx
        .select({
          id: accounts.id,
          name: accounts.name,
          workspaceId: accounts.workspaceId,
        })
        .from(accounts)
        .where(eq(accounts.id, accountId));
      const units = await listUnits(tx, account);
      const stale = (await listChunks(tx, accountId)).filter(
        (row) => !units.has(unitId(row.source, row.sourceId)),
      );
      if (stale.length)
        await tx.delete(contextChunks).where(
          inArray(
            contextChunks.id,
            stale.map((row) => row.id),
          ),
        );
      return true;
    });
  });
}
