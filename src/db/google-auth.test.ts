import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NO_PASSWORD_HASH, SESSION_COOKIE } from "@/lib/auth";
import {
  consumePasswordResetToken,
  createFirstUser,
  createHostedUser,
  insertSession,
  issuePasswordResetToken,
} from "@/lib/auth-store";
import { googleCallback, startGoogleSignIn } from "@/lib/google-auth-handlers";
import { resolveSession } from "@/lib/session";
import { createGoogleMock } from "../../mock-google/server";
import * as pools from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const app = "http://rigour.test";
const flowCookie = "rigour_google_flow";

describe.skipIf(!connectionString)("Google sign-in", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const mock = createGoogleMock({ clientId: "id", clientSecret: "secret" });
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
    await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
  }, 15000);

  beforeEach(async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    vi.stubEnv("APP_URL", app);
    vi.stubEnv("GOOGLE_SIGNIN_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_SIGNIN_CLIENT_SECRET", "secret");
    vi.stubEnv(
      "GOOGLE_SIGNIN_BASE_URL",
      `http://127.0.0.1:${(mock.address() as AddressInfo).port}`,
    );
    await pool.query("TRUNCATE users CASCADE");
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mock.close();
    mock.closeAllConnections();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  /** Runs start and the provider's approval, returning the callback request. */
  async function authorize(grant: Record<string, string>) {
    const start = await startGoogleSignIn(
      new NextRequest(`${app}/api/auth/google/start`),
    );
    const flow = start.cookies.get(flowCookie)!;
    expect(flow).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/api/auth/google",
    });
    const url = new URL(start.headers.get("location")!);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      redirect_uri: `${app}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      code_challenge_method: "S256",
    });
    url.pathname = "/approve";
    for (const [key, value] of Object.entries(grant))
      url.searchParams.set(key, value);
    const approved = await fetch(url, { redirect: "manual" });
    return new NextRequest(approved.headers.get("location")!, {
      headers: { cookie: `${flowCookie}=${flow.value}` },
    });
  }

  async function signIn(grant: Record<string, string>) {
    const response = await googleCallback(await authorize(grant));
    const token = response.cookies.get(SESSION_COOKIE)?.value;
    const location = new URL(response.headers.get("location")!);
    return {
      error: location.searchParams.get("error"),
      path: location.pathname,
      user: token ? await resolveSession(token) : null,
    };
  }

  const password = (email: string) => ({
    name: "Password User",
    email,
    passwordHash: "test-fixture",
  });
  const identities = () => db.select().from(schema.userIdentities);
  const storedUsers = () => db.select().from(schema.users);

  it("creates a verified owner and workspace, then signs in by subject", async () => {
    const first = await signIn({
      email: "New@Example.test",
      name: "New Person",
      sub: "1",
    });
    expect(first).toMatchObject({ error: null, path: "/" });
    expect(first.user).toMatchObject({
      email: "new@example.test",
      name: "New Person",
      role: "owner",
      emailVerifiedAt: expect.any(Date),
    });
    expect((await storedUsers())[0].passwordHash).toBe(NO_PASSWORD_HASH);

    const again = await signIn({ email: "new@example.test", sub: "1" });
    expect(again.user).toMatchObject({ id: first.user!.id });
    expect(await identities()).toHaveLength(1);
  });

  it("moves account recovery with a changed Google address", async () => {
    const first = await signIn({ email: "old@example.test", sub: "1" });
    const reset = (await issuePasswordResetToken("old@example.test"))!;

    const renamed = await signIn({ email: "new@example.test", sub: "1" });
    expect(renamed.user).toMatchObject({
      id: first.user!.id,
      email: "new@example.test",
    });
    expect(await identities()).toMatchObject([{ email: "new@example.test" }]);
    expect(await issuePasswordResetToken("old@example.test")).toBeNull();
    expect(
      await consumePasswordResetToken(reset.token, async () => "taken-over"),
    ).toBe(false);
  });

  it("keeps the address when it is untrusted or already in use", async () => {
    await createHostedUser(password("used@example.test"), "Team");
    const first = await signIn({ email: "mine@example.test", sub: "1" });
    const grants: Record<string, string>[] = [
      { email: "used@example.test", sub: "1" },
      { email: "other@example.test", sub: "1", claims: '{"hd":null}' },
    ];
    for (const grant of grants)
      expect((await signIn(grant)).user).toMatchObject({
        id: first.user!.id,
        email: "mine@example.test",
      });
  });

  it("links a verified account with the same email and keeps its password", async () => {
    const existing = (await createHostedUser(
      password("owner@example.test"),
      "Team",
    ))!;
    await db.update(schema.users).set({ emailVerifiedAt: new Date() });

    const result = await signIn({ email: "owner@example.test", sub: "2" });
    expect(result.user).toMatchObject({
      id: existing.user.id,
      name: "Password User",
      workspaceId: existing.workspace.id,
    });
    expect((await storedUsers())[0].passwordHash).toBe("test-fixture");
    expect(await identities()).toMatchObject([
      { userId: existing.user.id, provider: "google", providerSubject: "2" },
    ]);

    expect(
      await signIn({ email: "owner@example.test", sub: "other" }),
    ).toMatchObject({ error: "account_conflict", user: null });
  });

  it("discards the password of an unverified account when linking it", async () => {
    await createHostedUser(password("squatted@example.test"), "Team");
    const result = await signIn({
      email: "squatted@example.test",
      name: "Real Owner",
    });
    expect(result.user).toMatchObject({ name: "Real Owner" });
    expect((await storedUsers())[0].passwordHash).toBe(NO_PASSWORD_HASH);
    const [link] = await db.select().from(schema.emailVerificationTokens);
    expect(link.usedAt).not.toBeNull();
  });

  it("trusts only addresses that Google is authoritative for", async () => {
    await createHostedUser(password("person@other.test"), "Team");
    for (const grant of [
      { email: "person@other.test", claims: '{"hd":null}' },
      { email: "person@other.test", claims: '{"email_verified":false}' },
    ])
      expect(await signIn(grant)).toMatchObject({
        error: "untrusted_email",
        user: null,
      });
    expect(await identities()).toHaveLength(0);
    expect((await signIn({ email: "someone@gmail.com" })).user).toMatchObject({
      email: "someone@gmail.com",
    });
  });

  it("returns to the team that was joined last", async () => {
    const own = await signIn({ email: "joiner@example.test", sub: "1" });
    const team = (await createHostedUser(
      password("lead@example.test"),
      "Team",
    ))!;
    await db.insert(schema.workspaceMembers).values({
      workspaceId: team.workspace.id,
      userId: own.user!.id,
      role: "member",
    });
    expect(
      (await signIn({ sub: "1", email: "joiner@example.test" })).user,
    ).toMatchObject({ workspaceId: own.user!.workspaceId });

    // Accepting an invitation opens a session in the joined workspace.
    await insertSession(db, own.user!.id, team.workspace.id);
    expect(
      (await signIn({ sub: "1", email: "joiner@example.test" })).user,
    ).toMatchObject({ workspaceId: team.workspace.id, role: "member" });
  });

  it("limits self-hosted sign-up to the first owner, but links members", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    const first = await signIn({ email: "first@example.test" });
    expect(first.user).toMatchObject({
      role: "owner",
      workspaceId: await getDefaultWorkspaceId(db),
    });
    expect(await signIn({ email: "stranger@example.test" })).toMatchObject({
      error: "no_account",
      path: "/login",
      user: null,
    });
    expect(await createFirstUser(password("second@example.test"))).toBeNull();
    expect(await storedUsers()).toHaveLength(1);

    await db.delete(schema.workspaceMembers);
    expect(await signIn({ email: "first@example.test" })).toMatchObject({
      error: "no_access",
      user: null,
    });
  });

  it("refuses disabled accounts", async () => {
    await db
      .insert(schema.users)
      .values({ ...password("demo@example.test"), passwordHash: "!" });
    expect(await signIn({ email: "demo@example.test" })).toMatchObject({
      error: "no_access",
    });
    await signIn({ email: "gone@example.test" });
    await db
      .update(schema.users)
      .set({ passwordHash: "!" })
      .where(eq(schema.users.email, "gone@example.test"));
    expect(await signIn({ email: "gone@example.test" })).toMatchObject({
      error: "no_access",
      user: null,
    });
  });

  it.each([
    ['{"aud":"someone-else"}'],
    ['{"iss":"https://evil.test"}'],
    ['{"exp":1}'],
    ['{"nonce":"replayed"}'],
    ['{"aud":["id","other"]}'],
  ])("rejects an ID token with %s", async (claims) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await signIn({ email: "x@example.test", claims })).toMatchObject({
      error: "failed",
      user: null,
    });
    expect(await storedUsers()).toHaveLength(0);
  });

  it("requires the state and verifier of the browser that started", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const request = await authorize({ email: "x@example.test" });
    const cookie = request.headers.get("cookie")!;
    const [state, nonce] = request.cookies.get(flowCookie)!.value.split(".");
    for (const forged of [
      new NextRequest(request.nextUrl),
      new NextRequest(`${app}/api/auth/google/callback?code=a&state=b`, {
        headers: { cookie },
      }),
      new NextRequest(request.nextUrl, {
        headers: { cookie: `${flowCookie}=${state}.${nonce}.wrong-verifier` },
      }),
    ]) {
      const response = await googleCallback(forged);
      expect(response.headers.get("location")).toBe(
        `${app}/login?error=failed`,
      );
      expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    }
    expect(await storedUsers()).toHaveLength(0);
  });

  it("starts on the host that Google returns to", async () => {
    const start = (query = "") =>
      startGoogleSignIn(
        new NextRequest(`${app}/api/auth/google/start${query}`, {
          headers: { host: "alias.example.test" },
        }),
      );
    const moved = await start();
    expect(moved.headers.get("location")).toBe(
      `${app}/api/auth/google/start?canonical=1`,
    );
    expect(moved.cookies.get(flowCookie)).toBeUndefined();

    // A proxy that rewrites Host must not cause a redirect loop.
    const proxied = await start("?canonical=1");
    expect(proxied.cookies.get(flowCookie)).toBeDefined();
  });

  it("reports cancellation and missing configuration", async () => {
    const request = await authorize({ email: "x@example.test" });
    request.nextUrl.searchParams.set("error", "access_denied");
    expect((await googleCallback(request)).headers.get("location")).toBe(
      `${app}/login?error=cancelled`,
    );

    vi.stubEnv("GOOGLE_SIGNIN_CLIENT_SECRET", "");
    const start = await startGoogleSignIn(
      new NextRequest(`${app}/api/auth/google/start`),
    );
    expect(start.headers.get("location")).toBe(
      `${app}/login?error=unavailable`,
    );
  });

  it("is not readable by the workspace database role", async () => {
    const { rows } = await pool.query(
      `SELECT has_table_privilege('rigour_app', 'user_identities', 'SELECT,INSERT,UPDATE,DELETE') AS allowed`,
    );
    expect(rows).toEqual([{ allowed: false }]);
  });
});
