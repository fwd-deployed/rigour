import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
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
import { POST as exchange } from "@/app/api/auth/desktop/exchange/route";
import { GET as start } from "@/app/api/auth/desktop/start/route";
import { createOpaqueToken, hashPassword, SESSION_COOKIE } from "@/lib/auth";
import { createFirstUser, revokeAllUserSessions } from "@/lib/auth-store";
import { DESKTOP_FLOW_COOKIE } from "@/lib/desktop-auth-handlers";
import { computeCodeChallenge } from "@/lib/desktop-auth-store";
import { resolveSession } from "@/lib/session";
import * as pools from "./index";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const app = "https://rigour.test";

describe.skipIf(!connectionString)("Desktop PKCE auth (Postgres)", () => {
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

  beforeEach(async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    vi.stubEnv("APP_URL", app);
    await db.delete(schema.desktopAuthCodes);
    await db.delete(schema.sessions);
    await db.delete(schema.workspaceMembers);
    await db.delete(schema.users);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin?.end();
  });

  it("completes the full start -> rigour://auth/callback -> exchange PKCE flow and rejects replays", async () => {
    const first = await createFirstUser({
      name: "Ada Byron",
      email: "ada@rigour.test",
      passwordHash: await hashPassword("correct horse battery staple"),
    });
    expect(first).not.toBeNull();

    const verifier = createOpaqueToken();
    const challenge = computeCodeChallenge(verifier);
    const state = createOpaqueToken();

    // 1. Unauthenticated browser hits /api/auth/desktop/start -> /login with cookie.
    const unauth = await start(
      new NextRequest(
        `${app}/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
      ),
    );
    expect(unauth.status).toBe(303);
    expect(unauth.headers.get("location")).toBe(`${app}/login`);
    const flowCookie = unauth.cookies.get(DESKTOP_FLOW_COOKIE)?.value;
    expect(flowCookie).toBe(`${challenge}.${state}`);

    // 2. After signing in, browser returns to /api/auth/desktop/start with both cookies.
    const started = await start(
      new NextRequest(`${app}/api/auth/desktop/start`, {
        headers: {
          cookie: `${SESSION_COOKIE}=${first!.token}; ${DESKTOP_FLOW_COOKIE}=${flowCookie}`,
        },
      }),
    );
    expect(started.status).toBe(303);
    const callback = new URL(started.headers.get("location") ?? "");
    expect(callback.protocol).toBe("rigour:");
    expect(callback.host).toBe("auth");
    expect(callback.pathname).toBe("/callback");
    expect(callback.searchParams.get("state")).toBe(state);
    const code = callback.searchParams.get("code") ?? "";
    expect(code).toHaveLength(43);

    // 3. Desktop app exchanges code + verifier for a fresh session cookie.
    const exchanged = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      }),
    );
    expect(exchanged.status).toBe(200);
    const body = (await exchanged.json()) as {
      user: { id: string; email: string; name: string };
    };
    expect(body.user.email).toBe("ada@rigour.test");
    const desktopToken = exchanged.cookies.get(SESSION_COOKIE)?.value ?? "";
    expect(desktopToken).not.toBe(first!.token);
    const resolved = await resolveSession(desktopToken);
    expect(resolved?.email).toBe("ada@rigour.test");

    // 4. Replaying the same code fails.
    const replay = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      }),
    );
    expect(replay.status).toBe(401);
  });

  it("rejects wrong verifier, burns the code, and rejects expired codes", async () => {
    const first = await createFirstUser({
      name: "Ada Byron",
      email: "ada@rigour.test",
      passwordHash: await hashPassword("correct horse battery staple"),
    });
    const verifier = createOpaqueToken();
    const challenge = computeCodeChallenge(verifier);
    const state = createOpaqueToken();

    const started = await start(
      new NextRequest(
        `${app}/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
        { headers: { cookie: `${SESSION_COOKIE}=${first!.token}` } },
      ),
    );
    const code = new URL(
      started.headers.get("location") ?? "",
    ).searchParams.get("code")!;

    // Wrong verifier fails...
    const wrong = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: createOpaqueToken() }),
      }),
    );
    expect(wrong.status).toBe(401);

    // ...and burns the code so retrying with the right verifier also fails.
    const burned = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      }),
    );
    expect(burned.status).toBe(401);

    // Expired code fails.
    const started2 = await start(
      new NextRequest(
        `${app}/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
        { headers: { cookie: `${SESSION_COOKIE}=${first!.token}` } },
      ),
    );
    const code2 = new URL(
      started2.headers.get("location") ?? "",
    ).searchParams.get("code")!;
    await db
      .update(schema.desktopAuthCodes)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.desktopAuthCodes.userId, first!.user.id));

    const expired = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: code2, code_verifier: verifier }),
      }),
    );
    expect(expired.status).toBe(401);
  });

  it("invalidates pending desktop codes when user sessions are revoked", async () => {
    const first = await createFirstUser({
      name: "Ada Byron",
      email: "ada@rigour.test",
      passwordHash: await hashPassword("correct horse battery staple"),
    });
    const verifier = createOpaqueToken();
    const challenge = computeCodeChallenge(verifier);
    const state = createOpaqueToken();

    const started = await start(
      new NextRequest(
        `${app}/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
        { headers: { cookie: `${SESSION_COOKIE}=${first!.token}` } },
      ),
    );
    const code = new URL(
      started.headers.get("location") ?? "",
    ).searchParams.get("code")!;

    await revokeAllUserSessions(first!.user.id);

    const revoked = await exchange(
      new NextRequest(`${app}/api/auth/desktop/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      }),
    );
    expect(revoked.status).toBe(401);
  });
});
