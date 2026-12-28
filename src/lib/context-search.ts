import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import {
  resolveWorkspaceId,
  withActiveWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import { type AnyPgColumn, unionAll } from "drizzle-orm/pg-core";
import { accounts, contextChunks, useCases } from "@/db/schema";

const candidates = 50;
// Reciprocal rank fusion damping constant.
const rankConstant = 60;

type Database = WorkspaceDb;

/** Rows with no use case, or one hosted on this deployment. */
export const onDeployment = (
  db: Database,
  useCaseId: AnyPgColumn,
  deploymentId: string,
) =>
  or(
    isNull(useCaseId),
    inArray(
      useCaseId,
      db
        .select({ id: useCases.id })
        .from(useCases)
        .where(eq(useCases.deploymentId, deploymentId)),
    ),
  );

export type ContextSearch = {
  /** Omit to search every account. */
  accountId?: string;
  useCaseId?: string;
  /** Excludes content of use cases hosted elsewhere. */
  deploymentId?: string;
  excludeSource?: string;
  query: string;
  /** Without one, only keyword matches are returned. */
  embedding?: number[] | null;
  /** Limits semantic matches to vectors from this model. */
  embeddingModel?: string;
  /** Drops semantic matches less similar than this (cosine). */
  minSimilarity?: number;
  /** Match keywords if any word appears, not only all of them. */
  anyTerm?: boolean;
  limit?: number;
};

export async function searchContext({
  accountId,
  useCaseId,
  deploymentId,
  excludeSource,
  query,
  embedding,
  embeddingModel,
  minSimilarity,
  anyTerm,
  limit = 10,
}: ContextSearch) {
  return withActiveWorkspaceDb(async (db) => {
    const workspaceId = resolveWorkspaceId();
    // Explicit on top of RLS, so both rankings are tenant-scoped on their own.
    const scope = and(
      eq(contextChunks.workspaceId, workspaceId),
      accountId ? eq(contextChunks.accountId, accountId) : undefined,
      useCaseId ? eq(contextChunks.useCaseId, useCaseId) : undefined,
      deploymentId
        ? onDeployment(db, contextChunks.useCaseId, deploymentId)
        : undefined,
      excludeSource ? ne(contextChunks.source, excludeSource) : undefined,
      inArray(
        contextChunks.accountId,
        db
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.workspaceId, workspaceId),
              isNull(accounts.archivedAt),
            ),
          ),
      ),
    );
    const tsquery = anyTerm
      ? sql`replace(plainto_tsquery('english', ${query})::text, '&', '|')::tsquery`
      : sql`websearch_to_tsquery('english', ${query})`;
    const relevance = sql`ts_rank_cd(${contextChunks.searchVector}, ${tsquery})`;
    const rankedBy = (order: ReturnType<typeof sql>) => ({
      id: contextChunks.id,
      rank: sql<number>`row_number() over (order by ${order}, ${contextChunks.id})`.as(
        "rank",
      ),
    });

    const keyword = db
      .select(rankedBy(sql`${relevance} desc`))
      .from(contextChunks)
      .where(and(scope, sql`${contextChunks.searchVector} @@ ${tsquery}`))
      .orderBy(desc(relevance), asc(contextChunks.id))
      .limit(candidates);
    let ranked = keyword.$dynamic();
    if (embedding) {
      // The HNSW index is shared by all workspaces and filtered afterwards, so
      // keep scanning until enough rows in scope are found. That needs pgvector
      // 0.8; older versions reject the setting, so it is only set if it exists.
      await db.execute(sql`SELECT '[1]'::vector`); // Loads its settings.
      const { rowCount: iterative } = await db.execute(
        sql`SELECT set_config('hnsw.iterative_scan', 'strict_order', true), set_config('hnsw.ef_search', '100', true) WHERE current_setting('hnsw.iterative_scan', true) IS NOT NULL`,
      );
      const distance = cosineDistance(contextChunks.embedding, embedding);
      // Ordered by distance alone, which is what lets the index serve it.
      const nearest = db
        .select({
          id: contextChunks.id,
          distance: sql<number>`${distance}`.as("distance"),
        })
        .from(contextChunks)
        .where(
          and(
            scope,
            isNotNull(contextChunks.embedding),
            embeddingModel
              ? eq(contextChunks.embeddingModel, embeddingModel)
              : undefined,
          ),
        )
        // "+ 0" bypasses the index, for an exact scan without iterative scans.
        .orderBy(iterative ? distance : sql`(${distance}) + 0`)
        .limit(candidates)
        .as("nearest");
      const semantic = db
        .select({
          id: nearest.id,
          rank: sql<number>`row_number() over (order by ${nearest.distance}, ${nearest.id})`.as(
            "rank",
          ),
        })
        .from(nearest)
        .where(
          minSimilarity === undefined
            ? undefined
            : lte(nearest.distance, 1 - minSimilarity),
        );
      ranked = unionAll(semantic, keyword) as unknown as typeof ranked;
    }
    const matches = ranked.as("matches");

    const score =
      sql<number>`sum(1.0 / (${rankConstant}::int + ${matches.rank}))`.mapWith(
        Number,
      );
    return db
      .select({
        id: contextChunks.id,
        accountId: contextChunks.accountId,
        useCaseId: contextChunks.useCaseId,
        connectionId: contextChunks.connectionId,
        source: contextChunks.source,
        sourceId: contextChunks.sourceId,
        sourceUrl: contextChunks.sourceUrl,
        chunkIndex: contextChunks.chunkIndex,
        content: contextChunks.content,
        score,
      })
      .from(matches)
      .innerJoin(contextChunks, eq(contextChunks.id, matches.id))
      .groupBy(contextChunks.id)
      .orderBy(desc(score), asc(contextChunks.id))
      .limit(limit);
  });
}
