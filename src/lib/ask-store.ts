import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, activities, asks, deployments } from "@/db/schema";
import type { AskChanges, AskFields, AskFilters } from "./asks";

function database() {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

type ReadSession = Pick<ReturnType<typeof database>, "select">;

function activeAccounts(db: ReadSession) {
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(isNull(accounts.archivedAt));
}

export function listAsks(filters: AskFilters) {
  const db = database();
  return db
    .select()
    .from(asks)
    .where(
      and(
        inArray(asks.accountId, activeAccounts(db)),
        filters.accountId ? eq(asks.accountId, filters.accountId) : undefined,
        filters.deploymentId
          ? eq(asks.deploymentId, filters.deploymentId)
          : undefined,
        filters.kind ? eq(asks.kind, filters.kind) : undefined,
        filters.status ? eq(asks.status, filters.status) : undefined,
        filters.waitingOn ? eq(asks.waitingOn, filters.waitingOn) : undefined,
      ),
    )
    .orderBy(desc(asks.createdAt), desc(asks.id));
}

export class InvalidAskDeployment extends Error {}

async function deploymentAccount(db: ReadSession, id: string) {
  const [record] = await db
    .select({ accountId: deployments.accountId })
    .from(deployments)
    .where(eq(deployments.id, id))
    .for("share");
  return record?.accountId;
}

export function createAsk(fields: AskFields) {
  return database().transaction(async (tx) => {
    const [account] = await tx
      .update(accounts)
      .set({ lastActivityAt: sql`now()` })
      .where(
        and(eq(accounts.id, fields.accountId), isNull(accounts.archivedAt)),
      )
      .returning({ id: accounts.id });
    if (!account) return undefined;
    if (
      fields.deploymentId &&
      (await deploymentAccount(tx, fields.deploymentId)) !== account.id
    )
      throw new InvalidAskDeployment();
    const [ask] = await tx.insert(asks).values(fields).returning();
    return ask;
  });
}

export function updateAsk(id: string, fields: AskChanges) {
  return database().transaction(async (tx) => {
    if (fields.deploymentId) {
      const accountId = await deploymentAccount(tx, fields.deploymentId);
      const [ask] = await tx
        .select({ accountId: asks.accountId })
        .from(asks)
        .where(
          and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(tx))),
        )
        .for("update");
      if (!ask) return undefined;
      if (!accountId || ask.accountId !== accountId)
        throw new InvalidAskDeployment();
    }
    const [updated] = await tx
      .update(asks)
      .set({ ...fields, updatedAt: sql`now()` })
      .where(and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(tx))))
      .returning();
    if (updated && fields.deploymentId !== undefined) {
      await tx
        .update(activities)
        .set({ deploymentId: updated.deploymentId })
        .where(eq(activities.askId, id));
    }
    return updated;
  });
}

export async function deleteAsk(id: string) {
  const db = database();
  const [record] = await db
    .delete(asks)
    .where(and(eq(asks.id, id), inArray(asks.accountId, activeAccounts(db))))
    .returning({ id: asks.id });
  return Boolean(record);
}
