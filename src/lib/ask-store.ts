import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withActiveWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import { accounts, activities, asks, useCases } from "@/db/schema";
import type { AskChanges, AskFields, AskFilters } from "./asks";

type ReadSession = Pick<WorkspaceDb, "select">;

function activeAccounts(db: ReadSession) {
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(isNull(accounts.archivedAt));
}

export function listAsks(filters: AskFilters) {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select()
      .from(asks)
      .where(
        and(
          inArray(asks.accountId, activeAccounts(db)),
          filters.accountId ? eq(asks.accountId, filters.accountId) : undefined,
          filters.useCaseId ? eq(asks.useCaseId, filters.useCaseId) : undefined,
          filters.kind ? eq(asks.kind, filters.kind) : undefined,
          filters.status ? eq(asks.status, filters.status) : undefined,
          filters.waitingOn ? eq(asks.waitingOn, filters.waitingOn) : undefined,
        ),
      )
      .orderBy(desc(asks.createdAt), desc(asks.id));
  });
}

export class InvalidAskUseCase extends Error {}

async function useCaseAccount(db: ReadSession, id: string) {
  const [record] = await db
    .select({ accountId: useCases.accountId })
    .from(useCases)
    .where(eq(useCases.id, id))
    .for("share");
  return record?.accountId;
}

export function createAsk(
  fields: AskFields,
  db?: Pick<WorkspaceDb, "transaction">,
) {
  return withActiveWorkspaceDb(async (scopedDb) => {
    return (db ?? scopedDb).transaction(async (tx) => {
      const [account] = await tx
        .update(accounts)
        .set({ lastActivityAt: sql`now()` })
        .where(
          and(eq(accounts.id, fields.accountId), isNull(accounts.archivedAt)),
        )
        .returning({ id: accounts.id, workspaceId: accounts.workspaceId });
      if (!account) return undefined;
      if (
        fields.useCaseId &&
        (await useCaseAccount(tx, fields.useCaseId)) !== account.id
      )
        throw new InvalidAskUseCase();
      const [ask] = await tx
        .insert(asks)
        .values({ ...fields, workspaceId: account.workspaceId })
        .returning();
      return ask;
    });
  });
}

export async function getAskStatus(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .select({ status: asks.status })
      .from(asks)
      .where(eq(asks.id, id));
    return record?.status;
  });
}

export function updateAsk(id: string, fields: AskChanges) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      if (fields.useCaseId) {
        const accountId = await useCaseAccount(tx, fields.useCaseId);
        const [ask] = await tx
          .select({ accountId: asks.accountId })
          .from(asks)
          .where(
            and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(tx))),
          )
          .for("update");
        if (!ask) return undefined;
        if (!accountId || ask.accountId !== accountId)
          throw new InvalidAskUseCase();
      }
      const [updated] = await tx
        .update(asks)
        .set({ ...fields, updatedAt: sql`now()` })
        .where(
          and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(tx))),
        )
        .returning();
      if (updated && fields.useCaseId !== undefined) {
        await tx
          .update(activities)
          .set({ useCaseId: updated.useCaseId })
          .where(eq(activities.askId, id));
      }
      return updated;
    });
  });
}

export async function deleteAsk(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .delete(asks)
      .where(and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(db))))
      .returning({ id: asks.id });
    return Boolean(record);
  });
}
