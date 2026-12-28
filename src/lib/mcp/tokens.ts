import { createHash, randomBytes } from "node:crypto";
import { withActiveWorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";
import { and, desc, eq } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { apiTokens } from "@/db/schema";

const tokenPattern = /^rgr_[\w-]{43}$/;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const listed = {
  id: apiTokens.id,
  name: apiTokens.name,
  createdAt: apiTokens.createdAt,
  lastUsedAt: apiTokens.lastUsedAt,
};

export async function createApiToken(userId: string, name: string) {
  return withActiveWorkspaceDb(async (db) => {
    const token = `rgr_${randomBytes(32).toString("base64url")}`;
    const [record] = await db
      .insert(apiTokens)
      .values({
        userId,
        name,
        tokenHash: hash(token),
        workspaceId: resolveWorkspaceId(),
      })
      .returning(listed);
    return { ...record, token };
  });
}

export function listApiTokens(userId: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select(listed)
      .from(apiTokens)
      .where(eq(apiTokens.userId, userId))
      .orderBy(desc(apiTokens.createdAt));
  });
}

export async function revokeApiToken(userId: string, id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
      .returning({ id: apiTokens.id });
    return Boolean(record);
  });
}

export async function findApiTokenWorkspace(token: string) {
  if (!tokenPattern.test(token)) return undefined;
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  const [record] = await db
    .select({ workspaceId: apiTokens.workspaceId })
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hash(token)));
  return record?.workspaceId;
}

/** The owner of a token, or undefined if it was never issued or was revoked. */
export async function tokenOwner(token: string) {
  return withActiveWorkspaceDb(async (db) => {
    if (!tokenPattern.test(token)) return undefined;
    const [record] = await db
      .update(apiTokens)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiTokens.tokenHash, hash(token)))
      .returning({ userId: apiTokens.userId });
    return record?.userId;
  });
}
