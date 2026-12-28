import { randomUUID } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import {
  desktopAuthCodes,
  emailVerificationTokens,
  passwordResetTokens,
  sessions,
  users,
  workspaceMembers,
  workspaceRole,
  workspaces,
} from "@/db/schema";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { recordAuditEvent } from "./audit";
import {
  createOpaqueToken,
  DISABLED_PASSWORD_HASH,
  hashOpaqueToken,
  isOpaqueToken,
  SESSION_TTL,
} from "./auth";
import { isHostedMode } from "./deployment-mode";

const publicFields = { id: users.id, name: users.name, email: users.email };

export type WorkspaceUser = { id: string; name: string; email: string };
export type WorkspaceRole = (typeof workspaceRole.enumValues)[number];
export type SessionUser = WorkspaceUser & {
  workspaceId: string;
  role: WorkspaceRole;
  emailVerifiedAt: Date | null;
};

type NewUser = { name: string; email: string; passwordHash: string };

const now = sql`now()`;
const enabledUser = ne(users.passwordHash, DISABLED_PASSWORD_HASH);

function database() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

export async function signupAvailable() {
  if (isHostedMode()) return true;
  const [existing] = await database()
    .select({ id: users.id })
    .from(users)
    .where(enabledUser)
    .limit(1);
  return !existing;
}

export async function createFirstUser(input: NewUser) {
  return database().transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`);
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(enabledUser)
      .limit(1);
    if (existing) return null;

    const [user] = await tx
      .insert(users)
      .values({ ...input, emailVerifiedAt: now })
      .onConflictDoNothing({ target: users.email })
      .returning(publicFields);
    if (!user) return null;
    const workspaceId = await getDefaultWorkspaceId(tx);
    await tx
      .insert(workspaceMembers)
      .values({ workspaceId, userId: user.id, role: "owner" });
    return {
      user,
      workspaceId,
      token: await insertSession(tx, user.id, workspaceId),
    };
  });
}

type AuthWriter = Pick<ReturnType<typeof database>, "insert">;

async function insertVerificationToken(db: AuthWriter, userId: string) {
  const token = createOpaqueToken();
  await db.insert(emailVerificationTokens).values({
    userId,
    tokenHash: hashOpaqueToken(token),
    expiresAt: sql`now() + interval '24 hours'`,
  });
  return token;
}

export async function createHostedUser(input: NewUser, workspaceName: string) {
  return database().transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values(input)
      .onConflictDoNothing({ target: users.email })
      .returning(publicFields);
    if (!user) return null;

    const workspace = await insertOwnedWorkspace(tx, user.id, workspaceName);
    return {
      user,
      workspace,
      token: await insertVerificationToken(tx, user.id),
    };
  });
}

export async function insertOwnedWorkspace(
  db: AuthWriter,
  userId: string,
  workspaceName: string,
) {
  const prefix = workspaceName
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 48)
    .replace(/^-|-$/g, "");
  const [workspace] = await db
    .insert(workspaces)
    .values({
      name: workspaceName,
      slug: `${prefix || "workspace"}-${randomUUID()}`,
    })
    .returning({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
    });
  await db
    .insert(workspaceMembers)
    .values({ workspaceId: workspace.id, userId, role: "owner" });
  return workspace;
}

export async function issueVerificationToken(email: string) {
  return database().transaction(async (tx) => {
    const [user] = await tx
      .select(publicFields)
      .from(users)
      .where(
        and(eq(users.email, email), isNull(users.emailVerifiedAt), enabledUser),
      )
      .for("no key update");
    if (!user) return null;
    const [recent] = await tx
      .select({ id: emailVerificationTokens.id })
      .from(emailVerificationTokens)
      .where(
        and(
          eq(emailVerificationTokens.userId, user.id),
          gt(
            emailVerificationTokens.createdAt,
            sql`clock_timestamp() - interval '60 seconds'`,
          ),
        ),
      )
      .limit(1);
    return recent
      ? null
      : { user, token: await insertVerificationToken(tx, user.id) };
  });
}

export async function consumeVerificationToken(token: string) {
  if (!isOpaqueToken(token)) return false;
  return database().transaction(async (tx) => {
    const [record] = await tx
      .update(emailVerificationTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(emailVerificationTokens.tokenHash, hashOpaqueToken(token)),
          isNull(emailVerificationTokens.usedAt),
          gt(emailVerificationTokens.expiresAt, now),
        ),
      )
      .returning({ userId: emailVerificationTokens.userId });
    if (!record) return false;
    const [user] = await tx
      .update(users)
      .set({ emailVerifiedAt: now })
      .where(
        and(
          eq(users.id, record.userId),
          isNull(users.emailVerifiedAt),
          enabledUser,
        ),
      )
      .returning({ id: users.id });
    return Boolean(user);
  });
}

export async function issuePasswordResetToken(email: string) {
  return database().transaction(async (tx) => {
    const [user] = await tx
      .select(publicFields)
      .from(users)
      .where(and(eq(users.email, email.trim().toLowerCase()), enabledUser))
      .for("no key update");
    if (!user) return null;
    const [recent] = await tx
      .select({ id: passwordResetTokens.id })
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, user.id),
          gt(
            passwordResetTokens.createdAt,
            sql`clock_timestamp() - interval '60 seconds'`,
          ),
        ),
      )
      .limit(1);
    if (recent) return null;

    const token = createOpaqueToken();
    await tx.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashOpaqueToken(token),
      expiresAt: sql`now() + interval '1 hour'`,
    });
    return { user, token };
  });
}

export async function consumePasswordResetToken(
  token: string,
  getPasswordHash: () => Promise<string>,
) {
  if (!isOpaqueToken(token)) return false;
  const tokenHash = hashOpaqueToken(token);
  const result = await database().transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .innerJoin(passwordResetTokens, eq(passwordResetTokens.userId, users.id))
      .where(and(eq(passwordResetTokens.tokenHash, tokenHash), enabledUser))
      .for("no key update", { of: users });
    if (!user) return false;

    const [used] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .returning({ id: passwordResetTokens.id });
    if (!used) return false;

    const passwordHash = await getPasswordHash();
    await tx
      .update(users)
      .set({ passwordHash, updatedAt: now })
      .where(eq(users.id, user.id));
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetTokens.userId, user.id),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    await revokeUserSessions(tx, user.id);
    const memberships = await tx
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, user.id));
    return { userId: user.id, memberships };
  });
  if (!result) return false;
  for (const { workspaceId } of result.memberships.length
    ? result.memberships
    : [{ workspaceId: undefined }]) {
    await recordAuditEvent({
      action: "auth.password_reset",
      workspaceId,
      actorId: result.userId,
    });
  }
  return true;
}

export async function findUserForLogin(email: string) {
  const [user] = await database()
    .select({
      ...publicFields,
      passwordHash: users.passwordHash,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return user ?? null;
}

export async function insertSession(
  db: AuthWriter,
  userId: string,
  workspaceId: string,
) {
  const token = createOpaqueToken();
  await db.insert(sessions).values({
    userId,
    workspaceId,
    tokenHash: hashOpaqueToken(token),
    expiresAt: sql`now() + ${SESSION_TTL} * interval '1 second'`,
  });
  return token;
}

export async function createSession(
  userId: string,
  expectedPasswordHash?: string,
) {
  return database().transaction(async (tx) => {
    const hosted = isHostedMode();
    const [member] = await tx
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          enabledUser,
          expectedPasswordHash === undefined
            ? undefined
            : eq(users.passwordHash, expectedPasswordHash),
          hosted ? isNotNull(users.emailVerifiedAt) : undefined,
          hosted
            ? undefined
            : eq(workspaceMembers.workspaceId, await getDefaultWorkspaceId(tx)),
        ),
      )
      // Return to the workspace of the latest session, such as a joined team.
      .orderBy(
        sql`(select max(${sessions.createdAt}) from ${sessions} where ${sessions.userId} = ${users.id} and ${sessions.workspaceId} = ${workspaceMembers.workspaceId}) desc nulls last`,
        workspaceMembers.createdAt,
        workspaceMembers.id,
      )
      .limit(1)
      .for("share", { of: users });
    return member ? insertSession(tx, userId, member.workspaceId) : null;
  });
}

export async function findSessionUser(
  token: string,
): Promise<SessionUser | null> {
  const [user] = await database()
    .select({
      ...publicFields,
      workspaceId: sessions.workspaceId,
      role: workspaceMembers.role,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(workspaces, eq(workspaces.id, sessions.workspaceId))
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.userId, sessions.userId),
        eq(workspaceMembers.workspaceId, sessions.workspaceId),
      ),
    )
    .where(
      and(
        eq(sessions.tokenHash, hashOpaqueToken(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
        enabledUser,
        isHostedMode()
          ? isNotNull(users.emailVerifiedAt)
          : eq(workspaces.slug, "default"),
      ),
    )
    .limit(1);
  return user ?? null;
}

export async function revokeSessionByToken(token: string) {
  if (!isOpaqueToken(token)) return;
  const [session] = await database()
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(sessions.tokenHash, hashOpaqueToken(token)),
        isNull(sessions.revokedAt),
      ),
    )
    .returning({ workspaceId: sessions.workspaceId, actorId: sessions.userId });
  return session;
}

export async function revokeUserSessions(
  db: Pick<ReturnType<typeof database>, "update">,
  userId: string,
) {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  await db
    .update(desktopAuthCodes)
    .set({ usedAt: now })
    .where(
      and(eq(desktopAuthCodes.userId, userId), isNull(desktopAuthCodes.usedAt)),
    );
}

export function revokeAllUserSessions(userId: string) {
  return revokeUserSessions(database(), userId);
}
