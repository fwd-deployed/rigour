import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, contacts } from "@/db/schema";
import type { ContactFields } from "./contacts";

type QuerySession = Pick<
  NonNullable<ReturnType<typeof getDb>>,
  "query" | "insert" | "update" | "delete"
>;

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
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    const [account] = await tx
      .select({ workspaceId: accounts.workspaceId })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)))
      .for("share");
    return account
      ? action(accountContacts(tx, accountId, account.workspaceId))
      : undefined;
  });
}
