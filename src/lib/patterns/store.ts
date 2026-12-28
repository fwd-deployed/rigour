import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import {
  withActiveWorkspaceDb,
  resolveWorkspaceId,
  type WorkspaceDb,
} from "@/db/workspaces";
import { accounts, activities, asks, patternRuns } from "@/db/schema";
import { cluster } from "./cluster";

const limit = 1000;

// Product Feedback and Blockers that were not turned down.
const candidates = and(
  inArray(asks.kind, ["Product Feedback", "Blocker"]),
  ne(asks.status, "Won't Do"),
  isNull(accounts.archivedAt),
);

const columns = {
  id: asks.id,
  title: asks.title,
  description: asks.description,
  kind: asks.kind,
  status: asks.status,
  useCaseId: asks.useCaseId,
  accountId: accounts.id,
  accountName: accounts.name,
  arr: accounts.arr,
};

const selectAsks = (db: WorkspaceDb) =>
  db
    .select(columns)
    .from(asks)
    .innerJoin(accounts, eq(accounts.id, asks.accountId));

export async function clusterAsks() {
  return withActiveWorkspaceDb(async (db) => {
    const rows = await selectAsks(db)
      .where(candidates)
      .orderBy(desc(asks.createdAt), asc(asks.id))
      .limit(limit);
    const { method, groups } = await cluster(
      rows.map((row) => ({
        id: row.id,
        title: row.title,
        text: row.description ?? "",
      })),
    );
    const account = new Map(rows.map((row) => [row.id, row.accountId]));
    // A pattern is something more than one account has hit.
    const themes = groups.filter(
      (ids) => new Set(ids.map((id) => account.get(id))).size > 1,
    );
    await db.transaction(async (tx) => {
      const workspaceId = resolveWorkspaceId();
      await tx
        .delete(patternRuns)
        .where(eq(patternRuns.workspaceId, workspaceId));
      await tx.insert(patternRuns).values({ workspaceId, method, themes });
    });
  });
}

/** The latest run's themes, rolled up from the records as they are now. */
export async function listPatterns() {
  return withActiveWorkspaceDb(async (db) => {
    const [run] = await db
      .select()
      .from(patternRuns)
      .where(eq(patternRuns.workspaceId, resolveWorkspaceId()))
      .orderBy(desc(patternRuns.createdAt))
      .limit(1);
    if (!run) return { ranAt: null, method: null, themes: [] };
    const ids = run.themes.flat();
    const [rows, notes] = await Promise.all([
      selectAsks(db).where(and(candidates, inArray(asks.id, ids))),
      db
        .select({ askId: activities.askId, summary: activities.summary })
        .from(activities)
        .where(inArray(activities.askId, ids))
        .orderBy(asc(activities.occurredAt)),
    ]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    // The last activity on an ask usually says how it was settled.
    const latest = new Map(notes.map((note) => [note.askId, note.summary]));

    const themes = run.themes.flatMap((members) => {
      const found = members.flatMap((id) => byId.get(id) ?? []);
      const affected = [
        ...new Map(
          found.map((row) => [
            row.accountId,
            { id: row.accountId, name: row.accountName, arr: row.arr },
          ]),
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name));
      if (affected.length < 2) return [];
      const items = found.map((row) => ({
        id: row.id,
        title: row.title,
        kind: row.kind,
        status: row.status,
        account: { id: row.accountId, name: row.accountName },
        url: `${row.useCaseId ? `/use-cases/${row.useCaseId}` : `/accounts/${row.accountId}`}?tab=asks#ask-${row.id}`,
        workaround:
          row.status === "Done"
            ? (latest.get(row.id) ?? row.description)
            : undefined,
      }));
      return [
        {
          title: found[0].title,
          accounts: affected,
          accountCount: affected.length,
          arr: affected.reduce((sum, item) => sum + (item.arr ?? 0), 0),
          accountsWithoutArr: affected.filter((item) => item.arr === null)
            .length,
          open: items.filter((item) => item.status !== "Done"),
          resolved: items.filter((item) => item.status === "Done"),
        },
      ];
    });
    themes.sort((a, b) => b.arr - a.arr || b.accountCount - a.accountCount);
    return { ranAt: run.createdAt, method: run.method, themes };
  });
}
