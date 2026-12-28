import { and, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { accounts, activities, asks, users } from "@/db/schema";
import {
  getCurrentWorkspaceId,
  withActiveWorkspaceDb,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import { recordWebhookDelivery } from "./job-store";
import type { CompletedItem, TrackerAdapter } from "./trackers/adapter";

const hosts = { linear: "linear.app", github: "github.com" };

async function matchingAsks(
  db: Pick<WorkspaceDb, "select">,
  adapter: TrackerAdapter,
  key: string,
) {
  const candidates = await db
    .select({
      id: asks.id,
      workspaceId: asks.workspaceId,
      externalUrl: asks.externalUrl,
    })
    .from(asks)
    .innerJoin(accounts, eq(accounts.id, asks.accountId))
    .where(
      and(
        ilike(asks.externalUrl, `%${hosts[adapter.provider]}/%`),
        ne(asks.status, "Done"),
        isNull(accounts.archivedAt),
      ),
    );
  return candidates.filter((ask) => adapter.linkKey(ask.externalUrl!) === key);
}

export async function completeLinkedAsks(
  adapter: TrackerAdapter,
  item: CompletedItem | null,
  deliveryId: string,
  /** The workspace that the delivery's connection or installation belongs to. */
  scope?: {
    workspaceId: string;
    /** Applied once per delivery, in the same transaction that records it. */
    revokeAccess?: () => Promise<void>;
  },
) {
  const complete = async (db: WorkspaceDb) => {
    if (!(await recordWebhookDelivery(db, adapter.provider, deliveryId)))
      return 0;
    await scope?.revokeAccess?.();
    if (!item) return 0;
    const ids = (await matchingAsks(db, adapter, item.key)).map(({ id }) => id);
    if (!ids.length) return 0;
    // Only asks that change here get a milestone, so redeliveries are no-ops.
    const completed = await db
      .update(asks)
      .set({ status: "Done", updatedAt: sql`now()` })
      .where(
        and(
          inArray(asks.id, ids),
          ne(asks.status, "Done"),
          inArray(
            asks.accountId,
            db
              .select({ id: accounts.id })
              .from(accounts)
              .where(isNull(accounts.archivedAt)),
          ),
        ),
      )
      .returning();
    const [actor] = item.actorEmail
      ? await db
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = lower(${item.actorEmail})`)
      : [];
    const occurredAt = sql`${item.completedAt.toISOString()}::timestamptz`;
    for (const ask of completed) {
      const [account] = await db
        .update(accounts)
        .set({
          lastActivityAt: sql`GREATEST(COALESCE(${accounts.lastActivityAt}, ${occurredAt}), ${occurredAt})`,
        })
        .where(eq(accounts.id, ask.accountId))
        .returning({ fdeOwnerId: accounts.fdeOwnerId });
      await db.insert(activities).values({
        workspaceId: ask.workspaceId,
        accountId: ask.accountId,
        useCaseId: ask.useCaseId,
        askId: ask.id,
        kind: "Milestone",
        summary: item.summary,
        authorId: actor?.id ?? account.fdeOwnerId,
        occurredAt: item.completedAt,
      });
    }
    return completed.length;
  };

  if (scope) return withWorkspaceDb(scope.workspaceId, complete);

  if (
    getCurrentWorkspaceId() ||
    (process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") === "self_hosted"
  )
    return withActiveWorkspaceDb(complete);

  if (!item) return 0;
  const system = getSystemDb();
  if (!system) throw new Error("Database unavailable");
  const matches = await matchingAsks(system, adapter, item.key);
  const workspaceIds = new Set(matches.map(({ workspaceId }) => workspaceId));
  let count = 0;
  for (const workspaceId of workspaceIds)
    count += await withWorkspaceDb(workspaceId, complete);
  return count;
}
