import { and, asc, eq, isNull } from "drizzle-orm";
import { withActiveWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import { accounts, contacts } from "@/db/schema";
import type { ContactFields } from "./contacts";

type QuerySession = Pick<WorkspaceDb, "query" | "insert" | "update" | "delete">;

function accountContacts(
  db: QuerySession,
  accountId: string,
  workspaceId: string,
) {
  const belongsToAccount = eq(contacts.accountId, accountId);
  const contactWhere = (contactId: string) =>
    and(belongsToAccount, eq(contacts.id, contactId));
  return {
    list: () =>
      db.query.contacts.findMany({
        where: belongsToAccount,
        orderBy: [asc(contacts.name), asc(contacts.id)],
      }),
    async create(fields: ContactFields) {
      const [contact] = await db
        .insert(contacts)
        .values({ ...fields, accountId, workspaceId })
        .returning();
      return contact;
    },
    async update(contactId: string, fields: Partial<ContactFields>) {
      const [contact] = await db
        .update(contacts)
        .set({ ...fields, updatedAt: new Date() })
        .where(contactWhere(contactId))
        .returning();
      return contact;
    },
    async remove(contactId: string) {
      const [contact] = await db
        .delete(contacts)
        .where(contactWhere(contactId))
        .returning({ id: contacts.id });
      return Boolean(contact);
    },
  };
}

export type ContactStore = ReturnType<typeof accountContacts>;

export async function withActiveContactAccount<T>(
  accountId: string,
  action: (store: ContactStore) => Promise<T>,
) {
  return withActiveWorkspaceDb(async (db) => {
    const [account] = await db
      .select({ workspaceId: accounts.workspaceId })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)))
      .for("share");
    return account
      ? action(accountContacts(db, accountId, account.workspaceId))
      : undefined;
  });
}
