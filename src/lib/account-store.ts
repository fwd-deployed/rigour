import { and, asc, eq, ilike, isNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { accounts, users } from "@/db/schema";
import type { AccountFields, AccountFilters } from "./accounts";

function database() {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

const ownerWithAccount = {
  fdeOwner: { columns: { id: true, name: true } },
} as const;
export async function listAccountOwners() {
  return database()
    .select({ id: users.id, name: users.name })
    .from(users)
    .orderBy(asc(users.name), asc(users.id));
}

export async function listAccounts(filters: AccountFilters) {
  const search = filters.q
    ? `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`
    : undefined;
  return database().query.accounts.findMany({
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
}

export async function getAccount(id: string) {
  return database().query.accounts.findFirst({
    where: and(eq(accounts.id, id), isNull(accounts.archivedAt)),
    with: ownerWithAccount,
  });
}

export async function createAccount(fields: AccountFields) {
  const [record] = await database()
    .insert(accounts)
    .values({ ...fields, workspaceId: await getDefaultWorkspaceId() })
    .returning({ id: accounts.id });
  return getAccount(record.id);
}

export async function updateAccount(
  id: string,
  fields: Partial<AccountFields>,
) {
  const [record] = await database()
    .update(accounts)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
    .returning({ id: accounts.id });
  return record ? getAccount(record.id) : undefined;
}

export async function archiveAccount(id: string) {
  const timestamp = new Date();
  const [record] = await database()
    .update(accounts)
    .set({ archivedAt: timestamp, updatedAt: timestamp })
    .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
    .returning({ id: accounts.id });
  return Boolean(record);
}
