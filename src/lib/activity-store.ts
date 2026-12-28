import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withActiveWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import { accounts, activities, asks, useCases } from "@/db/schema";
import type {
  ActivityChanges,
  ActivityCreate,
  ActivityFilters,
} from "./activities";
import {
  indexCallSummary,
  removeIndexedCallSummary,
} from "./context-index/store";

type ReadSession = Pick<WorkspaceDb, "select">;

function activeAccounts(db: ReadSession) {
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(isNull(accounts.archivedAt));
}

export function listActivities(filters: ActivityFilters, limit?: number) {
  return withActiveWorkspaceDb(async (db) => {
    return db.query.activities.findMany({
      where: and(
        inArray(activities.accountId, activeAccounts(db)),
        filters.accountId
          ? eq(activities.accountId, filters.accountId)
          : undefined,
        filters.useCaseId
          ? eq(activities.useCaseId, filters.useCaseId)
          : undefined,
        filters.kind ? eq(activities.kind, filters.kind) : undefined,
        filters.openFollowups
          ? and(
              eq(activities.kind, "Follow-up"),
              isNull(activities.completedAt),
            )
          : undefined,
      ),
      with: {
        author: { columns: { name: true } },
        useCase: { columns: { id: true, title: true } },
        ask: { columns: { id: true, title: true } },
      },
      orderBy: [
        desc(activities.occurredAt),
        desc(activities.createdAt),
        desc(activities.id),
      ],
      limit,
    });
  });
}

export type ActivityDetails = Awaited<
  ReturnType<typeof listActivities>
>[number];

export class InvalidActivity extends Error {}

export function createActivity(
  fields: ActivityCreate,
  authorId: string,
  db?: Pick<WorkspaceDb, "transaction">,
) {
  return withActiveWorkspaceDb(async (scopedDb) => {
    return (db ?? scopedDb).transaction(async (tx) => {
      const occurredAt = fields.occurredAt
        ? sql`${fields.occurredAt.toISOString()}::timestamptz`
        : sql`now()`;
      const [account] = await tx
        .update(accounts)
        .set({
          lastActivityAt: sql`GREATEST(COALESCE(${accounts.lastActivityAt}, ${occurredAt}), ${occurredAt})`,
        })
        .where(
          and(eq(accounts.id, fields.accountId), isNull(accounts.archivedAt)),
        )
        .returning({ id: accounts.id, workspaceId: accounts.workspaceId });
      if (!account) return undefined;

      let useCaseId: string | null = null;
      if (fields.useCaseId) {
        const [useCase] = await tx
          .select({ id: useCases.id, accountId: useCases.accountId })
          .from(useCases)
          .where(eq(useCases.id, fields.useCaseId))
          .for("share");
        if (!useCase || useCase.accountId !== account.id)
          throw new InvalidActivity(
            "Choose a use case that belongs to this account.",
          );
        useCaseId = useCase.id;
      }

      if (fields.askId) {
        const [ask] = await tx
          .select({ accountId: asks.accountId, useCaseId: asks.useCaseId })
          .from(asks)
          .where(eq(asks.id, fields.askId))
          .for("share");
        if (!ask || ask.accountId !== account.id || ask.useCaseId !== useCaseId)
          throw new InvalidActivity(
            "Choose an ask that belongs to this account and matches the selected use case.",
          );
      }

      const [activity] = await tx
        .insert(activities)
        .values({
          ...fields,
          workspaceId: account.workspaceId,
          accountId: account.id,
          useCaseId,
          authorId,
          occurredAt,
        })
        .returning();
      return activity;
    });
  });
}

export function updateActivity(id: string, changes: ActivityChanges) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      const { completed, dueAt, summary } = changes;
      const scope = and(
        eq(activities.id, id),
        inArray(activities.accountId, activeAccounts(tx)),
      );
      if (completed !== undefined || dueAt !== undefined) {
        const [activity] = await tx
          .select({ kind: activities.kind })
          .from(activities)
          .where(scope)
          .for("update");
        if (!activity) return undefined;
        if (activity.kind !== "Follow-up")
          throw new InvalidActivity(
            "Only follow-ups can have a due date or completion status.",
          );
      }
      const [activity] = await tx
        .update(activities)
        .set({
          summary,
          dueAt,
          completedAt:
            completed === undefined ? undefined : completed ? sql`now()` : null,
        })
        .where(scope)
        .returning();
      if (
        activity?.kind === "Call" &&
        summary !== undefined &&
        (await removeIndexedCallSummary(tx, activity.id))
      )
        await indexCallSummary(tx, activity);
      return activity;
    });
  });
}

export async function deleteActivity(id: string) {
  return withActiveWorkspaceDb((db) =>
    db.transaction(async (tx) => {
      const [activity] = await tx
        .delete(activities)
        .where(
          and(
            eq(activities.id, id),
            inArray(activities.accountId, activeAccounts(tx)),
          ),
        )
        .returning({ id: activities.id, kind: activities.kind });
      if (!activity) return false;
      if (activity.kind === "Call")
        await removeIndexedCallSummary(tx, activity.id);
      return true;
    }),
  );
}
