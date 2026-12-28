import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { patchAsk } from "@/lib/ask-handlers";
import { createOpaqueToken, hashOpaqueToken, SESSION_COOKIE } from "@/lib/auth";
import { createSession } from "@/lib/auth-store";
import { registerExtensions, resetExtensions } from "@/lib/extensions/registry";
import { getConnectionTokens, saveConnection } from "@/lib/integration-store";
import {
  completeLinearOAuth,
  disconnectLinear,
  startLinearOAuth,
} from "@/lib/linear-handlers";
import { getValidAccessToken } from "@/lib/token-refresh";
import { postTrackerWebhook } from "@/lib/tracker-handlers";
import { pushAskStatus } from "@/lib/trackers";
import { linearDone, linearRequest } from "../../mock-trackers/fixtures";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;
const appUrl = "https://rigour.example.test";
const apiUrl = "https://linear-api.example.test";
const authorizeUrl = "https://linear.example.test/oauth/authorize";
const stateCookie = "rigour_linear_state";
const signingSecret = "provider-signing-secret";
const issueUrl = "https://linear.app/acme/issue/ENG-1";
const secondIssueUrl = "https://linear.app/acme-secondary/issue/ENG-1";
const orgA = "linear-org-acme";
const orgB = "linear-org-other";
const legacyOrg = "linear-org-legacy";

describe.skipIf(!connectionString)("Workspace-scoped Linear OAuth", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const api = vi.fn<typeof fetch>();
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  type Member = { userId: string; workspaceId: string; cookie: string };
  let acme: Member;
  let other: Member;

  async function member(slug: string, workspaceId?: string): Promise<Member> {
    workspaceId ??= (
      await db
        .insert(schema.workspaces)
        .values({ name: slug, slug })
        .returning()
    )[0].id;
    const [user] = await db
      .insert(schema.users)
      .values({
        email: `${slug}@example.test`,
        name: slug,
        passwordHash: "test-fixture",
        emailVerifiedAt: new Date(),
      })
      .returning();
    await db
      .insert(schema.workspaceMembers)
      .values({ workspaceId, userId: user.id, role: "admin" });
    const token = await createSession(user.id);
    return {
      userId: user.id,
      workspaceId,
      cookie: `${SESSION_COOKIE}=${token}`,
    };
  }

  const request = (path: string, cookie: string) =>
    new NextRequest(`${appUrl}${path}`, { headers: { cookie } });

  async function start(user: Member) {
    const response = await startLinearOAuth(
      request("/api/linear/oauth/start", user.cookie),
    );
    expect(response.status).toBe(307);
    const authorize = new URL(response.headers.get("location")!);
    expect(`${authorize.origin}${authorize.pathname}`).toBe(authorizeUrl);
    expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
      client_id: "provider-client",
      redirect_uri: `${appUrl}/api/linear/oauth/callback`,
      response_type: "code",
      scope: "read,write",
    });
    const state = authorize.searchParams.get("state")!;
    expect(response.cookies.get(stateCookie)?.value).toBe(state);
    return state;
  }

  async function callback(
    user: Member,
    state: string,
    code = "acme",
    cookieState = state,
  ) {
    const response = await completeLinearOAuth(
      request(
        `/api/linear/oauth/callback?code=${code}&state=${encodeURIComponent(state)}`,
        `${user.cookie}; ${stateCookie}=${cookieState}`,
      ),
    );
    expect(response.cookies.get(stateCookie)).toMatchObject({
      path: "/api/linear/oauth",
      maxAge: 0,
    });
    return new URL(response.headers.get("location")!).searchParams.get(
      "linear",
    );
  }

  async function connection(organizationId: string) {
    const [record] = await db
      .select()
      .from(schema.integrationConnections)
      .where(
        eq(schema.integrationConnections.externalAccountId, organizationId),
      );
    return record;
  }

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("LINEAR_OAUTH_AUTHORIZE_URL", authorizeUrl);
    vi.stubEnv("LINEAR_API_BASE_URL", apiUrl);
    vi.stubEnv("LINEAR_WEBHOOK_SECRET", "not-the-provider-secret");
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    registerExtensions({
      oauth: {
        getConfig: async (provider) =>
          provider === "linear"
            ? {
                clientId: "provider-client",
                clientSecret: "provider-secret",
                signingSecret,
              }
            : null,
      },
    });
    api.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe(apiUrl);
      expect(init?.method).toBe("POST");
      if (url.pathname === "/oauth/token") {
        const params = Object.fromEntries(
          new URLSearchParams(String(init?.body)),
        );
        expect(params).toMatchObject({
          client_id: "provider-client",
          client_secret: "provider-secret",
        });
        if (params.grant_type === "refresh_token") {
          expect(params.refresh_token).toBe("refresh-acme");
          return Response.json({
            access_token: "rotated-acme",
            expires_in: 3600,
          });
        }
        expect(params).toMatchObject({
          grant_type: "authorization_code",
          redirect_uri: `${appUrl}/api/linear/oauth/callback`,
        });
        if (params.code === "invalid")
          return new Response(null, { status: 400 });
        return Response.json({
          access_token: `access-${params.code}`,
          refresh_token: `refresh-${params.code}`,
          expires_in: 3600,
          scope: params.code === "legacy" ? ["read", "write"] : "read,write",
        });
      }
      expect(url.pathname).toBe("/graphql");
      const { query } = JSON.parse(String(init?.body));
      if (query.includes("viewer")) {
        const token = new Headers(init?.headers).get("Authorization");
        const organizations = new Map([
          ["Bearer access-acme", orgA],
          ["Bearer access-other", orgB],
          ["Bearer access-legacy", legacyOrg],
        ]);
        const id = organizations.get(token ?? "");
        expect(id).toBeDefined();
        return Response.json({
          data: { viewer: { organization: { id } } },
        });
      }
      if (query.startsWith("mutation"))
        return Response.json({ data: { issueUpdate: { success: true } } });
      const second =
        new Headers(init?.headers).get("Authorization") ===
        "Bearer access-second";
      return Response.json({
        data: {
          issue: {
            id: second ? "second-issue-id" : "linear-issue-id",
            url: second ? secondIssueUrl : issueUrl,
            state: { type: "started" },
            team: {
              states: {
                nodes: [{ id: "done-state", type: "completed", position: 0 }],
              },
            },
          },
        },
      });
    });
    vi.stubGlobal("fetch", api);
    acme = await member("acme");
    other = await member("other");
  }, 15000);

  afterAll(async () => {
    resetExtensions();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("binds state to the initiating admin, workspace and browser", async () => {
    const colleague = await member("colleague", acme.workspaceId);
    const alternate = {
      userId: acme.userId,
      workspaceId: other.workspaceId,
      cookie: "",
    };
    await db.insert(schema.workspaceMembers).values({
      userId: alternate.userId,
      workspaceId: alternate.workspaceId,
      role: "admin",
    });
    const token = createOpaqueToken();
    await db.insert(schema.sessions).values({
      userId: alternate.userId,
      workspaceId: alternate.workspaceId,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + 60_000),
    });
    alternate.cookie = `${SESSION_COOKIE}=${token}`;
    const state = await start(acme);
    expect(
      (await startLinearOAuth(request("/api/linear/oauth/start", ""))).status,
    ).toBe(401);
    expect(await callback(other, state)).toBe("error");
    expect(await callback(alternate, state)).toBe("error");
    expect(await callback(colleague, state)).toBe("error");
    expect(await callback(acme, state, "acme", "mismatched")).toBe("error");
    expect(await callback(acme, "forged")).toBe("error");
    expect(api).not.toHaveBeenCalled();
    expect(await callback(acme, state, "invalid")).toBe("error");
    expect(await connection(orgA)).toBeUndefined();
  });

  it("stores encrypted OAuth credentials and does not move an organization to another workspace", async () => {
    expect(await callback(acme, await start(acme))).toBe("connected");
    const record = await connection(orgA);
    expect(record).toMatchObject({
      workspaceId: acme.workspaceId,
      authType: "oauth",
      scopes: ["read", "write"],
    });
    expect(record.accessTokenEncrypted).not.toContain("access-acme");
    expect(record.refreshTokenEncrypted).not.toContain("refresh-acme");
    expect(
      await withWorkspaceDb(acme.workspaceId, () =>
        getConnectionTokens(record.id),
      ),
    ).toMatchObject({
      accessToken: "access-acme",
      refreshToken: "refresh-acme",
    });
    expect(await callback(other, await start(other))).toBe("error");
    expect(await connection(orgA)).toEqual(record);
    expect(await callback(other, await start(other), "other")).toBe(
      "connected",
    );
  });

  it("refreshes encrypted access tokens through the provider and preserves an omitted refresh token", async () => {
    const record = await connection(orgA);
    await db
      .update(schema.integrationConnections)
      .set({ tokenExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.integrationConnections.id, record.id));
    expect(
      await getValidAccessToken(other.workspaceId, record.id),
    ).toBeUndefined();
    expect(await getValidAccessToken(acme.workspaceId, record.id)).toBe(
      "rotated-acme",
    );
    const updated = await connection(orgA);
    expect(updated.accessTokenEncrypted).not.toBe(record.accessTokenEncrypted);
    expect(updated.accessTokenEncrypted).not.toContain("rotated-acme");
    expect(updated.refreshTokenEncrypted).not.toContain("refresh-acme");
    expect(updated.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(
      await withWorkspaceDb(acme.workspaceId, () =>
        getConnectionTokens(record.id),
      ),
    ).toMatchObject({
      accessToken: "rotated-acme",
      refreshToken: "refresh-acme",
    });
  });

  it("completes only the owning workspace's Ask, ignoring unknown and missing organizations", async () => {
    const accounts = await db
      .insert(schema.accounts)
      .values(
        [acme, other].map(({ workspaceId, userId }) => ({
          workspaceId,
          name: "Account",
          tier: "Enterprise" as const,
          fdeOwnerId: userId,
        })),
      )
      .returning();
    const asks = await db
      .insert(schema.asks)
      .values(
        accounts.map(({ id, workspaceId }) => ({
          workspaceId,
          accountId: id,
          title: "Linked Ask",
          externalUrl: issueUrl,
          status: "Open" as const,
          kind: "Blocker" as const,
          waitingOn: "Core Product" as const,
          priority: "P1" as const,
        })),
      )
      .returning();
    const deliveries = db
      .select({ workspaceId: schema.webhookDeliveries.workspaceId })
      .from(schema.webhookDeliveries);
    const deliver = (organizationId?: string, secret = signingSecret) => {
      const { path, body, headers } = linearRequest(
        linearDone(issueUrl, undefined, organizationId),
        secret,
      );
      return postTrackerWebhook(
        new NextRequest(`${appUrl}${path}`, { method: "POST", body, headers }),
        "linear",
      );
    };
    expect((await deliver(orgA, "wrong-secret")).status).toBe(401);
    expect(await (await deliver("unknown")).json()).toEqual({ completed: 0 });
    expect(await (await deliver()).json()).toEqual({ completed: 0 });
    expect(await (await deliver("")).json()).toEqual({ completed: 0 });
    expect(await deliveries).toEqual([]);
    expect(await (await deliver(orgA)).json()).toEqual({ completed: 1 });
    const statuses = await db.select().from(schema.asks);
    expect(
      asks.map(({ id }) => statuses.find((ask) => ask.id === id)?.status),
    ).toEqual(["Done", "Open"]);
    const milestones = await db
      .select()
      .from(schema.activities)
      .where(
        inArray(
          schema.activities.askId,
          asks.map(({ id }) => id),
        ),
      );
    expect(milestones).toMatchObject([
      { workspaceId: acme.workspaceId, askId: asks[0].id, kind: "Milestone" },
    ]);
    expect(await deliveries).toEqual([{ workspaceId: acme.workspaceId }]);
  });

  it("sends outbound updates with the owning workspace's valid token and keeps the mock offline", async () => {
    api.mockClear();
    vi.stubEnv("TRACKER_SYNC_MODE", "live");
    await pushAskStatus(issueUrl, "Done", acme.workspaceId);
    await pushAskStatus(issueUrl, "Done", other.workspaceId);
    expect(
      api.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get("Authorization"),
      ),
    ).toEqual([
      "Bearer rotated-acme",
      "Bearer rotated-acme",
      "Bearer access-other",
      "Bearer access-other",
    ]);
    api.mockClear();
    vi.stubEnv("TRACKER_SYNC_MODE", "mock");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      await pushAskStatus(issueUrl, "Done", acme.workspaceId);
      expect(log).toHaveBeenCalledWith(
        "[mock linear] issueUpdate ENG-1 -> mock-state-completed",
      );
      expect(api).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("updates an Ask linked to the second Linear organization in the workspace", async () => {
    await withWorkspaceDb(acme.workspaceId, () =>
      saveConnection({
        provider: "linear",
        externalAccountId: "linear-org-acme-secondary",
        authType: "oauth",
        accessToken: "access-second",
      }),
    );
    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.workspaceId, acme.workspaceId));
    const [ask] = await db
      .insert(schema.asks)
      .values({
        workspaceId: acme.workspaceId,
        accountId: account.id,
        title: "Ask in secondary organization",
        externalUrl: secondIssueUrl,
        status: "Open",
        kind: "Blocker",
        waitingOn: "Core Product",
        priority: "P1",
      })
      .returning();
    const request = new NextRequest(`${appUrl}/api/asks/${ask.id}`, {
      method: "PATCH",
      headers: { cookie: acme.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Done" }),
    });
    const deferred: (() => Promise<void>)[] = [];
    vi.stubEnv("TRACKER_SYNC_MODE", "live");
    api.mockClear();
    const response = await withWorkspaceDb(acme.workspaceId, () =>
      patchAsk(request, { params: Promise.resolve({ id: ask.id }) }, (task) =>
        deferred.push(task),
      ),
    );
    expect(response.status).toBe(200);
    expect(deferred).toHaveLength(1);
    await deferred[0]();
    expect(
      api.mock.calls.map(([, init]) => ({
        token: new Headers(init?.headers).get("Authorization"),
        variables: JSON.parse(String(init?.body)).variables,
      })),
    ).toEqual([
      { token: "Bearer rotated-acme", variables: { id: "ENG-1" } },
      { token: "Bearer access-second", variables: { id: "ENG-1" } },
      {
        token: "Bearer access-second",
        variables: { id: "second-issue-id", stateId: "done-state" },
      },
    ]);

    api.mockClear();
    api.mockResolvedValueOnce(
      Response.json({ errors: [{ message: "Issue not found" }] }),
    );
    await pushAskStatus(secondIssueUrl, "Done", acme.workspaceId);
    expect(api).toHaveBeenCalledTimes(3);
    expect(
      new Headers(api.mock.calls[2][1]?.headers).get("Authorization"),
    ).toBe("Bearer access-second");
    vi.stubEnv("TRACKER_SYNC_MODE", "mock");
  });

  it("only lets a workspace admin disconnect their own connection", async () => {
    const record = await connection(orgA);
    const path = `/api/linear/connections/${record.id}`;
    expect((await disconnectLinear(request(path, ""), record.id)).status).toBe(
      401,
    );
    expect(
      (await disconnectLinear(request(path, other.cookie), record.id)).status,
    ).toBe(404);
    expect(
      (await disconnectLinear(request(path, acme.cookie), record.id)).status,
    ).toBe(204);
    expect(await connection(orgA)).toBeUndefined();
  });

  it("connects older Linear apps that return OAuth scopes as an array", async () => {
    expect(await callback(acme, await start(acme), "legacy")).toBe("connected");
    expect(await connection(legacyOrg)).toMatchObject({
      workspaceId: acme.workspaceId,
      authType: "oauth",
      scopes: ["read", "write"],
    });
  });
});
