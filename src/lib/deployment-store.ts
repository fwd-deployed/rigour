import {
  and,
  asc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNull,
  ne,
  or,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  accounts,
  activities,
  asks,
  contextChunks,
  deployments,
  users,
} from "@/db/schema";
import type { DeploymentFields, DeploymentFilters } from "./deployments";

function database() {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

const selection = {
  ...getTableColumns(deployments),
  account: { id: accounts.id, name: accounts.name, health: accounts.health },
  fdeOwner: { id: users.id, name: users.name },
};

function joinedDeployments() {
  return database()
    .select(selection)
    .from(deployments)
    .innerJoin(accounts, eq(deployments.accountId, accounts.id))
    .innerJoin(users, eq(deployments.fdeOwnerId, users.id));
}

export function listDeployments(filters: DeploymentFilters) {
  const search = filters.q
    ? `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`
    : undefined;
  return joinedDeployments()
    .where(
      and(
        isNull(accounts.archivedAt),
        filters.stage ? eq(deployments.stage, filters.stage) : undefined,
        filters.accountId
          ? eq(deployments.accountId, filters.accountId)
          : undefined,
        filters.owner ? eq(deployments.fdeOwnerId, filters.owner) : undefined,
        search
          ? or(ilike(deployments.title, search), ilike(accounts.name, search))
          : undefined,
      ),
    )
    .orderBy(asc(deployments.title), asc(deployments.id));
}

export type DeploymentDetails = Awaited<
  ReturnType<typeof listDeployments>
>[number];

export async function getDeployment(id: string) {
  const [record] = await joinedDeployments()
    .where(and(eq(deployments.id, id), isNull(accounts.archivedAt)))
    .limit(1);
  return record;
}

export function listDeploymentAccounts() {
  return database()
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
    .orderBy(asc(accounts.name), asc(accounts.id));
}

export class InvalidDeploymentAccount extends Error {}

type WriteSession = Pick<ReturnType<typeof database>, "select">;

function activeAccounts(db: WriteSession) {
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(isNull(accounts.archivedAt));
}

async function checkAccount(db: WriteSession, id: string) {
  const [account] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
    .for("share");
  if (!account) throw new InvalidDeploymentAccount();
}

export async function createDeployment(fields: DeploymentFields) {
  const id = await database().transaction(async (tx) => {
    await checkAccount(tx, fields.accountId);
    const [record] = await tx
      .insert(deployments)
      .values(fields)
      .returning({ id: deployments.id });
    return record.id;
  });
  return getDeployment(id);
}

export async function updateDeployment(
  id: string,
  fields: Partial<DeploymentFields>,
) {
  const record = await database().transaction(async (tx) => {
    const { accountId } = fields;
    if (accountId) await checkAccount(tx, accountId);
    const [updated] = await tx
      .update(deployments)
      .set({ ...fields, updatedAt: new Date() })
      .where(
        and(
          eq(deployments.id, id),
          inArray(deployments.accountId, activeAccounts(tx)),
        ),
      )
      .returning({ id: deployments.id });
    if (updated && accountId) {
      await tx
        .update(asks)
        .set({ accountId })
        .where(and(eq(asks.deploymentId, id), ne(asks.accountId, accountId)));
      await tx
        .update(activities)
        .set({ accountId })
        .where(
          and(
            eq(activities.deploymentId, id),
            ne(activities.accountId, accountId),
          ),
        );
      await tx
        .update(contextChunks)
        .set({ accountId })
        .where(
          and(
            eq(contextChunks.deploymentId, id),
            ne(contextChunks.accountId, accountId),
          ),
        );
    }
    return updated;
  });
  return record ? getDeployment(record.id) : undefined;
}

export async function deleteDeployment(id: string) {
  const db = database();
  const [record] = await db
    .delete(deployments)
    .where(
      and(
        eq(deployments.id, id),
        inArray(deployments.accountId, activeAccounts(db)),
      ),
    )
    .returning({ id: deployments.id });
  return Boolean(record);
}
