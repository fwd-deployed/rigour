import { and, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, activities, asks, users } from "@/db/schema";
import type { CompletedItem, TrackerAdapter } from "./trackers/adapter";

const hosts = { linear: "linear.app", github: "github.com" };

export function completeLinkedAsks(
  adapter: TrackerAdapter,
  item: CompletedItem,
) {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    const candidates = await tx
      .select({ id: asks.id, externalUrl: asks.externalUrl })
      .from(asks)
      .where(ilike(asks.externalUrl, `%${hosts[adapter.provider]}/%`));
    const ids = candidates
      .filter((ask) => adapter.linkKey(ask.externalUrl!) === item.key)
      .map((ask) => ask.id);
    if (!ids.length) return 0;
    // Only asks that change here get a milestone, so redeliveries are no-ops.
    const completed = await tx
      .update(asks)
      .set({ status: "Done", updatedAt: sql`now()` })
      .where(
        and(
          inArray(asks.id, ids),
          ne(asks.status, "Done"),
          inArray(
            asks.accountId,
            tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(isNull(accounts.archivedAt)),
          ),
        ),
      )
      .returning();
    const [actor] = item.actorEmail
      ? await tx
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = lower(${item.actorEmail})`)
      : [];
    const occurredAt = sql`${item.completedAt.toISOString()}::timestamptz`;
    for (const ask of completed) {
      const [account] = await tx
        .update(accounts)
        .set({
          lastActivityAt: sql`GREATEST(COALESCE(${accounts.lastActivityAt}, ${occurredAt}), ${occurredAt})`,
        })
        .where(eq(accounts.id, ask.accountId))
        .returning({ fdeOwnerId: accounts.fdeOwnerId });
      await tx.insert(activities).values({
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
  });
}
