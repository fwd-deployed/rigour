import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createOpaqueToken, hashOpaqueToken, SESSION_TTL } from "@/lib/auth";
import {
  consumeVerificationToken,
  consumePasswordResetToken,
  createFirstUser,
  createHostedUser,
  createSession,
  issueVerificationToken,
  issuePasswordResetToken,
  revokeAllUserSessions,
  revokeSessionByToken,
  signupAvailable,
} from "@/lib/auth-store";
import { resolveSession } from "@/lib/session";
import * as pools from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const input = (email: string) => ({
  name: "Test User",
  email,
  passwordHash: "test-fixture",
});

describe.skipIf(!connectionString)("database-backed authentication", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const target = new URL(connectionString!);
    target.pathname = `/${database}`;
    pool = new Pool({ connectionString: target.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(pools, "getSystemDb").mockReturnValue(db);
    vi.spyOn(pools, "getDb").mockReturnValue(db);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it.each(["password_reset_tokens", "workspace_invites"])(
    "does not grant the workspace role access to %s",
    async (table) => {
      const { rows } = await pool.query(
        `SELECT has_table_privilege('rigour_app', $1, 'SELECT,INSERT,UPDATE,DELETE') AS allowed`,
        [table],
      );
      expect(rows).toEqual([{ allowed: false }]);
    },
  );

  it("admits only one concurrent self-hosted owner and verifies that owner", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    await db
      .insert(schema.users)
      .values({ ...input("demo@example.test"), passwordHash: "!" });
    expect(await signupAvailable()).toBe(true);
    const results = await Promise.all([
      createFirstUser(input("first@example.test")),
      createFirstUser(input("second@example.test")),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await signupAvailable()).toBe(false);
    const { user, token } = results.find((result) => result !== null)!;
    const workspaceId = await getDefaultWorkspaceId(db);
    expect(await db.select().from(schema.workspaceMembers)).toMatchObject([
      { userId: user.id, workspaceId, role: "owner" },
    ]);
    expect(await resolveSession(token)).toMatchObject({
      ...user,
      workspaceId,
      role: "owner",
      emailVerifiedAt: expect.any(Date),
    });
    const [stored] = await db.select().from(schema.sessions);
    expect(stored.tokenHash).toBe(hashOpaqueToken(token));
    expect(+stored.expiresAt - +stored.createdAt).toBe(SESSION_TTL * 1000);
    expect(
      await db
        .transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL ROLE rigour_app`);
          return tx.select().from(schema.sessions);
        })
        .catch((error: { cause?: { code?: string } }) => error.cause?.code),
    ).toBe("42501");
  });

  it("uses one-time unexpired verification links, and keeps hosted workspaces separate", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    expect(await signupAvailable()).toBe(true);
    const first = (await createHostedUser(
      input("hosted@example.test"),
      "The Team",
    ))!;
    const second = (await createHostedUser(
      input("other@example.test"),
      "The Team",
    ))!;
    expect(first.workspace.slug).toMatch(/^the-team-/);
    expect(await createSession(first.user.id)).toBeNull();
    expect(first.workspace.slug).not.toBe(second.workspace.slug);
    expect(
      await createHostedUser(input(first.user.email), "Duplicate"),
    ).toBeNull();
    const [stored] = await db
      .select()
      .from(schema.emailVerificationTokens)
      .where(eq(schema.emailVerificationTokens.userId, first.user.id));
    expect(stored.tokenHash).toBe(hashOpaqueToken(first.token));
    expect(+stored.expiresAt - +stored.createdAt).toBe(24 * 60 * 60 * 1000);
    expect(await issueVerificationToken(first.user.email)).toBeNull();
    await db
      .update(schema.emailVerificationTokens)
      .set({
        expiresAt: sql`now() - interval '1 second'`,
        createdAt: sql`now() - interval '61 seconds'`,
      })
      .where(eq(schema.emailVerificationTokens.id, stored.id));
    expect(await consumeVerificationToken(first.token)).toBe(false);
    expect(await consumeVerificationToken(createOpaqueToken())).toBe(false);
    expect(await issueVerificationToken("unknown@example.test")).toBeNull();
    const [resend] = (
      await Promise.all([
        issueVerificationToken(first.user.email),
        issueVerificationToken(first.user.email),
      ])
    ).filter((result) => result !== null);
    expect(resend).toBeDefined();
    const tokens = await db
      .select({ id: schema.emailVerificationTokens.id })
      .from(schema.emailVerificationTokens)
      .where(eq(schema.emailVerificationTokens.userId, first.user.id));
    expect(tokens).toHaveLength(2);
    const consumed = await Promise.all([
      consumeVerificationToken(resend.token),
      consumeVerificationToken(resend.token),
    ]);
    expect(consumed.sort()).toEqual([false, true]);
    expect(await issueVerificationToken(first.user.email)).toBeNull();
    const [used] = await db
      .select()
      .from(schema.emailVerificationTokens)
      .where(
        eq(
          schema.emailVerificationTokens.tokenHash,
          hashOpaqueToken(resend.token),
        ),
      );
    expect(used.usedAt).toBeInstanceOf(Date);
    const token = (await createSession(first.user.id))!;
    expect(await resolveSession(token)).toMatchObject({
      ...first.user,
      workspaceId: first.workspace.id,
      role: "owner",
      emailVerifiedAt: expect.any(Date),
    });
    await db
      .update(schema.workspaceMembers)
      .set({ role: "viewer" })
      .where(eq(schema.workspaceMembers.workspaceId, first.workspace.id));
    expect(await resolveSession(token)).toMatchObject({ role: "viewer" });
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    expect(await resolveSession(token)).toBeNull();
  });

  it("rejects unknown, expired, revoked, and former-member sessions", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    const {
      user,
      workspace,
      token: verification,
    } = (await createHostedUser(input("sessions@example.test"), "Sessions"))!;
    expect(await consumeVerificationToken(verification)).toBe(true);
    const issue = async () => (await createSession(user.id))!;
    const [expired, single, all, stillActive] = await Promise.all([
      issue(),
      issue(),
      issue(),
      issue(),
    ]);
    expect(await resolveSession()).toBeNull();
    expect(await resolveSession(createOpaqueToken())).toBeNull();
    await db
      .update(schema.sessions)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.sessions.tokenHash, hashOpaqueToken(expired)));
    expect(await resolveSession(expired)).toBeNull();
    await revokeSessionByToken(single);
    expect(await resolveSession(single)).toBeNull();
    expect(await resolveSession(stillActive)).not.toBeNull();
    await revokeAllUserSessions(user.id);
    expect(await resolveSession(all)).toBeNull();
    expect(await resolveSession(stillActive)).toBeNull();
    const former = await issue();
    await db
      .delete(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.workspaceId, workspace.id));
    expect(await resolveSession(former)).toBeNull();
    expect(await createSession(user.id)).toBeNull();
  });

  it("issues only one hashed reset token per minute for an enabled account", async () => {
    const email = "reset-throttle@example.test";
    const { user } = (await createHostedUser(input(email), "Reset"))!;
    expect(
      await issuePasswordResetToken("does-not-exist@example.test"),
    ).toBeNull();
    expect(await issuePasswordResetToken("demo@example.test")).toBeNull();
    const results = await Promise.all([
      issuePasswordResetToken(email),
      issuePasswordResetToken(` ${email.toUpperCase()} `),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const result = results.find((value) => value !== null)!;
    expect(result.user).toEqual(user);
    const [stored] = await db
      .select()
      .from(schema.passwordResetTokens)
      .where(eq(schema.passwordResetTokens.userId, user.id));
    expect(stored.tokenHash).toBe(hashOpaqueToken(result.token));
    expect(+stored.expiresAt - +stored.createdAt).toBe(60 * 60 * 1000);
  });

  it("consumes just one reset, invalidates other links and revokes only that user's sessions", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    const email = "reset-consume@example.test";
    const account = (await createHostedUser(input(email), "Reset"))!;
    const other = (await createHostedUser(
      input("reset-other@example.test"),
      "Other",
    ))!;
    expect(await consumeVerificationToken(account.token)).toBe(true);
    expect(await consumeVerificationToken(other.token)).toBe(true);
    const [firstSession, secondSession, otherSession] = await Promise.all([
      createSession(account.user.id),
      createSession(account.user.id),
      createSession(other.user.id),
    ]);
    expect(await resolveSession(firstSession!)).not.toBeNull();
    expect(await resolveSession(secondSession!)).not.toBeNull();

    const expireThrottle = () =>
      db
        .update(schema.passwordResetTokens)
        .set({ createdAt: sql`now() - interval '61 seconds'` })
        .where(eq(schema.passwordResetTokens.userId, account.user.id));
    const expired = (await issuePasswordResetToken(email))!;
    await db
      .update(schema.passwordResetTokens)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(
        eq(
          schema.passwordResetTokens.tokenHash,
          hashOpaqueToken(expired.token),
        ),
      );
    const skippedHash = vi.fn(async () => "unused");
    expect(await consumePasswordResetToken("malformed", skippedHash)).toBe(
      false,
    );
    expect(await consumePasswordResetToken(expired.token, skippedHash)).toBe(
      false,
    );
    expect(await resolveSession(firstSession!)).not.toBeNull();
    await expireThrottle();
    const first = (await issuePasswordResetToken(email))!;
    await expireThrottle();
    const second = (await issuePasswordResetToken(email))!;
    const [before] = await db
      .update(schema.users)
      .set({ updatedAt: sql`now() - interval '1 second'` })
      .where(eq(schema.users.id, account.user.id))
      .returning();

    const tokens = [first.token, second.token];
    const passwords = ["new-hash-one", "new-hash-two"];
    const hashers = passwords.map((hash) => vi.fn(async () => hash));
    const consumed = await Promise.all(
      tokens.map((token, index) =>
        consumePasswordResetToken(token, hashers[index]),
      ),
    );
    expect(consumed.filter(Boolean)).toHaveLength(1);
    expect(hashers.map((hasher) => hasher.mock.calls.length)).toEqual(
      consumed.map(Number),
    );
    const [updated] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, account.user.id));
    expect(updated.passwordHash).toBe(passwords[consumed.indexOf(true)]);
    expect(+updated.updatedAt).toBeGreaterThan(+before.updatedAt);
    for (const token of tokens)
      expect(await consumePasswordResetToken(token, skippedHash)).toBe(false);
    expect(skippedHash).not.toHaveBeenCalled();
    expect(await resolveSession(firstSession!)).toBeNull();
    expect(await resolveSession(secondSession!)).toBeNull();
    expect(await resolveSession(otherSession!)).not.toBeNull();
    expect(
      await createSession(account.user.id, before.passwordHash),
    ).toBeNull();
    expect(
      await createSession(account.user.id, updated.passwordHash),
    ).not.toBeNull();
  });
});
