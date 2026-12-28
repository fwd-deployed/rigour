import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createOpaqueToken, hashOpaqueToken, SESSION_TTL } from "@/lib/auth";
import {
  consumeVerificationToken,
  createFirstUser,
  createHostedUser,
  createSession,
  issueVerificationToken,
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
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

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
      emailVerifiedAt: expect.any(Date),
    });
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
});
