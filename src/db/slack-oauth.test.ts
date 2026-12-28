import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession } from "@/lib/auth-store";
import { registerExtensions, resetExtensions } from "@/lib/extensions/registry";
import { getConnectionTokens } from "@/lib/integration-store";
import { processNextJob } from "@/lib/job-worker";
import { handleSlackEvent } from "@/lib/slack-events";
import {
  finishSlackOAuth,
  postSlackConnection,
  postSlackEvent,
  startSlackOAuth,
} from "@/lib/slack-handlers";
import { createChannelMapping, getSlackConnection } from "@/lib/slack-store";
import { getValidAccessToken } from "@/lib/token-refresh";
import { botToken, externalTeamId, teamId } from "../../mock-slack/fixtures";
import { createSlackMock } from "../../mock-slack/server";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!connectionString)("Workspace-scoped Slack OAuth", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const signingSecret = "provider-signing-secret";
  const channel = "C0ACME0001";
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let app: Server;
  let mock: ReturnType<typeof createSlackMock>;
  let mockUrl: string;
  const deliveries: string[] = [];

  type Member = { workspaceId: string; userId: string; cookie: string };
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
      workspaceId,
      userId: user.id,
      cookie: `${SESSION_COOKIE}=${token}`,
    };
  }

  const browser = (path: string, cookie: string) =>
    new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } });

  async function start({ cookie }: Member) {
    const response = await startSlackOAuth(
      browser("/api/slack/oauth/start", cookie),
    );
    const authorize = new URL(response.headers.get("location")!);
    return authorize.searchParams.get("state")!;
  }

  async function callback(user: Member, state: string, cookieState = state) {
    const response = await finishSlackOAuth(
      browser(
        `/api/slack/oauth/callback?code=mock-code&state=${encodeURIComponent(state)}`,
        `${user.cookie}; rigour_slack_state=${cookieState}`,
      ),
    );
    return new URL(response.headers.get("location")!).searchParams.get("slack");
  }

  const connections = () => db.select().from(schema.integrationConnections);

  async function connection() {
    const [record] = await db
      .select()
      .from(schema.integrationConnections)
      .where(eq(schema.integrationConnections.externalAccountId, teamId));
    return record;
  }

  const expire = () =>
    db
      .update(schema.integrationConnections)
      .set({ tokenExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.integrationConnections.externalAccountId, teamId));

  const tokens = async () =>
    withWorkspaceDb(acme.workspaceId, async () =>
      getConnectionTokens((await connection()).id),
    );

  const freshToken = async () =>
    getValidAccessToken(acme.workspaceId, (await connection()).id);

  async function act(action: string, fields: Record<string, string>) {
    const response = await fetch(`${mockUrl}/mock/${action}`, {
      method: "POST",
      body: new URLSearchParams(fields),
    });
    const result = (await response.json()) as { ts: string; status: number };
    expect(result.status).toBe(200);
    return result;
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
    vi.stubEnv("APP_URL", "http://localhost:3000");

    app = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      deliveries.push(Buffer.concat(chunks).toString());
      const result = await postSlackEvent(
        new NextRequest("http://localhost/api/slack/events", {
          method: "POST",
          headers: request.headers as Record<string, string>,
          body: deliveries.at(-1),
        }),
      );
      response.writeHead(result.status).end(await result.text());
    });
    mock = createSlackMock({
      appUrl: await listen(app),
      signingSecret,
      tokenRotation: true,
    });
    mockUrl = await listen(mock);
    vi.stubEnv("SLACK_BASE_URL", mockUrl);
    // Credentials come only from the OAuthConfigProvider.
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    vi.stubEnv("SLACK_CLIENT_ID", "");
    vi.stubEnv("SLACK_CLIENT_SECRET", "");
    registerExtensions({
      oauth: {
        getConfig: async () => ({
          clientId: "provider-client",
          clientSecret: "provider-secret",
          signingSecret,
        }),
      },
    });
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("EMBEDDINGS_API_KEY", "");

    acme = await member("acme");
    other = await member("other");
  }, 15000);

  afterAll(async () => {
    app?.close();
    mock?.close();
    resetExtensions();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
  });

  it("binds the OAuth state to the workspace and user that started it", async () => {
    const state = await start(acme);
    const colleague = await member("colleague", acme.workspaceId);

    expect(await callback(other, state)).toBe("failed");
    expect(await callback(colleague, state)).toBe("failed");
    expect(await callback(acme, state, await start(acme))).toBe("failed");
    expect(await callback(acme, "forged")).toBe("failed");

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 11 * 60_000 });
    const stale = await start(acme).finally(() => vi.useRealTimers());
    expect(await callback(acme, stale)).toBe("failed");
    expect(await connections()).toEqual([]);
  });

  it("installs a rotating token into the starting workspace only", async () => {
    expect(await callback(acme, await start(acme))).toBe("connected");

    const installed = await connection();
    expect(installed).toMatchObject({
      workspaceId: acme.workspaceId,
      authType: "oauth",
    });
    expect(installed.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(installed.accessTokenEncrypted).not.toContain("xoxe");
    expect(await tokens()).toMatchObject({
      accessToken: expect.stringMatching(/^xoxe\.xoxb-/),
      refreshToken: expect.stringMatching(/^xoxe-1-/),
    });

    // The team cannot be taken over from another workspace.
    expect(await callback(other, await start(other))).toBe("failed");
    expect(await connections()).toHaveLength(1);
  });

  it("refreshes an expiring token once across concurrent callers", async () => {
    const before = await tokens();
    expect(await freshToken()).toBe(before!.accessToken);
    expect(mock.refreshCount()).toBe(0);

    await expire();
    const results = await Promise.all(Array.from({ length: 5 }, freshToken));

    expect(mock.refreshCount()).toBe(1);
    const after = await tokens();
    expect(new Set(results)).toEqual(new Set([after!.accessToken]));
    expect(after!.accessToken).not.toBe(before!.accessToken);
    expect(after!.refreshToken).not.toBe(before!.refreshToken);
    expect(after!.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("keeps a refreshed token when the caller's transaction rolls back", async () => {
    await expire();
    let refreshed: string | undefined;
    await expect(
      withWorkspaceDb(acme.workspaceId, async () => {
        refreshed = (await getSlackConnection({ teamId }))!.token;
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect((await tokens())!.accessToken).toBe(refreshed);
    expect(mock.refreshCount()).toBe(2);
  });

  it("does not expose a connection to another workspace", async () => {
    const { id } = await connection();
    await expire();
    expect(await getValidAccessToken(other.workspaceId, id)).toBeUndefined();
    expect(mock.refreshCount()).toBe(2);
  });

  it("routes a Slack Connect event to the installed workspace and ingests the thread", async () => {
    // The other organization has connected its own side of the channel.
    await db.insert(schema.integrationConnections).values({
      workspaceId: other.workspaceId,
      provider: "slack",
      externalAccountId: externalTeamId,
      authType: "api_token",
      accessTokenEncrypted: "unused",
    });
    const [account] = await db
      .insert(schema.accounts)
      .values({
        workspaceId: acme.workspaceId,
        name: "Acme",
        tier: "Startup",
        fdeOwnerId: acme.userId,
      })
      .returning();
    const { id: connectionId } = await connection();
    await withWorkspaceDb(acme.workspaceId, () =>
      createChannelMapping({
        connectionId,
        accountId: account.id,
        channelId: channel,
        name: "ext-acme",
      }),
    );
    const process = async () => {
      expect(await processNextJob(acme.workspaceId)).toBe(true);
      expect(await processNextJob(other.workspaceId)).toBe(false);
    };
    const content = async () =>
      (await db.select().from(schema.contextChunks)).map((chunk) => ({
        workspaceId: chunk.workspaceId,
        content: chunk.content,
      }));

    await expire();
    const user = "U0CUST0001";
    const root = await act("message", { channel, user, text: "Need exports" });
    expect(JSON.parse(deliveries.at(-1)!)).toMatchObject({
      team_id: externalTeamId,
      authorizations: [{ team_id: teamId }],
    });
    await process();
    expect(mock.refreshCount()).toBe(3);
    await act("message", {
      channel,
      user,
      text: "By Friday",
      thread_ts: root.ts,
    });
    await process();

    expect(await content()).toEqual([
      {
        workspaceId: acme.workspaceId,
        content: "Casey: Need exports\nCasey: By Friday",
      },
    ]);
  });

  it("drops the refresh token when a long-lived token replaces it", async () => {
    const response = await postSlackConnection(
      new NextRequest("http://localhost:3000/api/slack/connection", {
        method: "POST",
        headers: { cookie: acme.cookie, "content-type": "application/json" },
        body: JSON.stringify({ token: botToken }),
      }),
    );
    expect(response.status).toBe(201);
    expect(await tokens()).toEqual({
      accessToken: botToken,
      refreshToken: null,
      tokenExpiresAt: null,
    });
  });

  it("surfaces a rejected refresh token and keeps the stored one", async () => {
    expect(await callback(acme, await start(acme))).toBe("connected");
    const before = await tokens();
    await fetch(`${mockUrl}/api/oauth.v2.access`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: "provider-client",
        client_secret: "provider-secret",
        grant_type: "refresh_token",
        refresh_token: before!.refreshToken!,
      }),
    });
    await expire();
    await expect(freshToken()).rejects.toMatchObject({
      code: "invalid_refresh_token",
    });
    expect((await tokens())!.refreshToken).toBe(before!.refreshToken);

    // A channel ID change needs no token, so it is not lost meanwhile.
    const renamed = "C0NEW00001";
    await handleSlackEvent(
      {
        team_id: teamId,
        event: {
          type: "channel_id_changed",
          old_channel_id: channel,
          new_channel_id: renamed,
        },
      },
      acme.workspaceId,
    );
    expect(await db.select().from(schema.slackChannels)).toMatchObject([
      { channelId: renamed },
    ]);
  });
});
