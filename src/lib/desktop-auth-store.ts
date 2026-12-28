import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import {
  desktopAuthCodes,
  users,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import {
  createOpaqueToken,
  DISABLED_PASSWORD_HASH,
  hashOpaqueToken,
  isOpaqueToken,
} from "./auth";
import { insertSession, type WorkspaceUser } from "./auth-store";
import { isHostedMode } from "./deployment-mode";

const now = sql`now()`;
const enabledUser = ne(users.passwordHash, DISABLED_PASSWORD_HASH);

// RFC 7636: code_verifier is 43..=128 unreserved chars; S256 challenge is 43 base64url chars.
const challengePattern = /^[A-Za-z0-9_-]{43}$/;
const verifierPattern = /^[A-Za-z0-9\-._~]{43,128}$/;
const statePattern = /^[A-Za-z0-9_-]{16,128}$/;

function database() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

export function isValidCodeChallenge(value: unknown): value is string {
  return typeof value === "string" && challengePattern.test(value);
}

export function isValidCodeVerifier(value: unknown): value is string {
  return typeof value === "string" && verifierPattern.test(value);
}

export function isValidDesktopState(value: unknown): value is string {
  return typeof value === "string" && statePattern.test(value);
}

export function computeCodeChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

function challengesMatch(stored: string, candidate: string) {
  const a = Buffer.from(stored, "utf8");
  const b = Buffer.from(candidate, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function issueDesktopAuthCode(
  userId: string,
  workspaceId: string,
  codeChallenge: string,
) {
  const code = createOpaqueToken();
  await database()
    .insert(desktopAuthCodes)
    .values({
      userId,
      workspaceId,
      codeHash: hashOpaqueToken(code),
      codeChallenge,
      expiresAt: sql`now() + interval '2 minutes'`,
    });
  return code;
}

export async function exchangeDesktopAuthCode(
  code: string,
  codeVerifier: string,
): Promise<{ user: WorkspaceUser; workspaceId: string; token: string } | null> {
  if (!isOpaqueToken(code) || !isValidCodeVerifier(codeVerifier)) return null;
  const codeHash = hashOpaqueToken(code);
  const candidateChallenge = computeCodeChallenge(codeVerifier);

  return database().transaction(async (tx) => {
    const [consumed] = await tx
      .update(desktopAuthCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(desktopAuthCodes.codeHash, codeHash),
          isNull(desktopAuthCodes.usedAt),
          gt(desktopAuthCodes.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .returning({
        userId: desktopAuthCodes.userId,
        workspaceId: desktopAuthCodes.workspaceId,
        codeChallenge: desktopAuthCodes.codeChallenge,
      });

    if (!consumed) return null;
    if (!challengesMatch(consumed.codeChallenge, candidateChallenge)) {
      return null;
    }

    const [member] = await tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        workspaceId: workspaceMembers.workspaceId,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(
        and(
          eq(workspaceMembers.userId, consumed.userId),
          eq(workspaceMembers.workspaceId, consumed.workspaceId),
          enabledUser,
          isHostedMode()
            ? isNotNull(users.emailVerifiedAt)
            : eq(workspaces.slug, "default"),
        ),
      )
      .limit(1);

    if (!member) return null;

    const token = await insertSession(tx, member.id, member.workspaceId);
    return {
      user: { id: member.id, name: member.name, email: member.email },
      workspaceId: member.workspaceId,
      token,
    };
  });
}
