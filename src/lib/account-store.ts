import { and, asc, eq, ilike, isNull, or } from "drizzle-orm";
import { withActiveWorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";
import { accounts, users, workspaceMembers } from "@/db/schema";
import type { AccountFields, AccountFilters } from "./accounts";

const ownerWithAccount = {
  fdeOwner: { columns: { id: true, name: true } },
} as const;
export async function listAccountOwners() {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select({ id: users.id, name: users.name })
      .from(users)
      .innerJoin(
        workspaceMembers,
        and(
          eq(workspaceMembers.userId, users.id),
          eq(workspaceMembers.workspaceId, resolveWorkspaceId()),
        ),
      )
      .orderBy(asc(users.name), asc(users.id));
  });
}

export async function listAccounts(filters: AccountFilters) {
  return withActiveWorkspaceDb(async (db) => {
    const search = filters.q
      ? `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`
      : undefined;
    return db.query.accounts.findMany({
      where: and(
        isNull(accounts.archivedAt),
        filters.health ? eq(accounts.health, filters.health) : undefined,
        filters.tier ? eq(accounts.tier, filters.tier) : undefined,
        filters.owner ? eq(accounts.fdeOwnerId, filters.owner) : undefined,
        search
          ? or(ilike(accounts.name, search), ilike(accounts.domain, search))
          : undefined,
      ),
      with: ownerWithAccount,
      orderBy: [asc(accounts.name), asc(accounts.id)],
    });
  });
}

export async function getAccount(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db.query.accounts.findFirst({
      where: and(eq(accounts.id, id), isNull(accounts.archivedAt)),
      with: ownerWithAccount,
    });
  });
}

export async function createAccount(fields: AccountFields) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .insert(accounts)
      .values({ ...fields, workspaceId: resolveWorkspaceId() })
      .returning({ id: accounts.id });
    return getAccount(record.id);
  });
}

export async function updateAccount(
  id: string,
  fields: Partial<AccountFields>,
) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .update(accounts)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
      .returning({ id: accounts.id });
    return record ? getAccount(record.id) : undefined;
  });
}

export async function archiveAccount(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const timestamp = new Date();
    const [record] = await db
      .update(accounts)
      .set({ archivedAt: timestamp, updatedAt: timestamp })
      .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
      .returning({ id: accounts.id });
    return Boolean(record);
  });
}
