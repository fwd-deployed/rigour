import { createHash, randomBytes } from "node:crypto";
import {
  withActiveWorkspaceDb,
  resolveWorkspaceId,
  withWorkspaceDb,
} from "@/db/workspaces";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { apiTokens, workspaceMembers } from "@/db/schema";
import type { WorkspaceRole } from "../auth-store";
import { type TokenScope, tokenScopes } from "./scopes";

const tokenPattern = /^rgr_[\w-]{43}$/;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const listed = {
  id: apiTokens.id,
  name: apiTokens.name,
  createdAt: apiTokens.createdAt,
  lastUsedAt: apiTokens.lastUsedAt,
  scopes: apiTokens.scopes,
  expiresAt: apiTokens.expiresAt,
  expired: sql<boolean>`coalesce(${apiTokens.expiresAt} <= now(), false)`,
};

export async function createApiToken(
  userId: string,
  name: string,
  {
    scopes = [...tokenScopes],
    expiresInDays,
  }: { scopes?: TokenScope[]; expiresInDays?: number | null } = {},
) {
  return withActiveWorkspaceDb(async (db) => {
    const token = `rgr_${randomBytes(32).toString("base64url")}`;
    const [record] = await db
      .insert(apiTokens)
      .values({
        userId,
        name,
        tokenHash: hash(token),
        workspaceId: resolveWorkspaceId(),
        scopes,
        expiresAt: expiresInDays
          ? sql`now() + make_interval(days => ${expiresInDays}::int)`
          : null,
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

export async function revokeApiToken(workspaceId: string, id: string) {
  return withWorkspaceDb(workspaceId, async (db) => {
    const [record] = await db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, id), eq(apiTokens.workspaceId, workspaceId)))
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

/**
 * Who a token acts as and what it may do. Undefined if it was never issued, was
 * revoked, has expired, or its owner is no longer a member of the workspace.
 */
export type TokenOwner = {
  userId: string;
  scopes: TokenScope[];
  role: WorkspaceRole;
};

export async function authenticateToken(
  token: string,
): Promise<TokenOwner | undefined> {
  return withActiveWorkspaceDb(async (db) => {
    if (!tokenPattern.test(token)) return undefined;
    const [record] = await db
      .update(apiTokens)
      .set({ lastUsedAt: new Date() })
      .from(workspaceMembers)
      .where(
        and(
          eq(apiTokens.workspaceId, resolveWorkspaceId()),
          eq(apiTokens.tokenHash, hash(token)),
          or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, sql`now()`)),
          eq(workspaceMembers.workspaceId, apiTokens.workspaceId),
          eq(workspaceMembers.userId, apiTokens.userId),
        ),
      )
      .returning({
        userId: apiTokens.userId,
        scopes: apiTokens.scopes,
        role: workspaceMembers.role,
      });
    return record;
  });
}
