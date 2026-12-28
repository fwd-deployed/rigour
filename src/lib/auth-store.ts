import { eq, ne, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { users, workspaceMembers } from "@/db/schema";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { DISABLED_PASSWORD_HASH } from "./auth";

const publicFields = { id: users.id, name: users.name, email: users.email };

export type WorkspaceUser = { id: string; name: string; email: string };

function database() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

export async function signupAvailable() {
  const [existing] = await database()
    .select({ id: users.id })
    .from(users)
    .where(ne(users.passwordHash, DISABLED_PASSWORD_HASH))
    .limit(1);
  return !existing;
}

export async function createFirstUser(input: {
  name: string;
  email: string;
  passwordHash: string;
}) {
  return database().transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`);
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(ne(users.passwordHash, DISABLED_PASSWORD_HASH))
      .limit(1);
    if (existing) return null;

    const [user] = await tx
      .insert(users)
      .values(input)
      .onConflictDoNothing({ target: users.email })
      .returning(publicFields);
    if (!user) return null;
    await tx.insert(workspaceMembers).values({
      workspaceId: await getDefaultWorkspaceId(tx),
      userId: user.id,
      role: "owner",
    });
    return user;
  });
}

export async function findUserForLogin(email: string) {
  const [user] = await database()
    .select({ ...publicFields, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return user ?? null;
}

export async function findWorkspaceUser(id: string) {
  const [user] = await database()
    .select(publicFields)
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return user ?? null;
}
