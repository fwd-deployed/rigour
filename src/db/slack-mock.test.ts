import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveConnection } from "@/lib/integration-store";
import { slackApi } from "@/lib/slack-api";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import {
  finishSlackOAuth,
  postSlackEvent,
  startSlackOAuth,
} from "@/lib/slack-handlers";
import { syncChannel } from "@/lib/slack-ingest";
import { createChannelMapping } from "@/lib/slack-store";
import { botToken, teamId } from "../../mock-slack/fixtures";
import { createSlackMock } from "../../mock-slack/server";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

const connectionString = process.env.DATABASE_URL;

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!connectionString)("Mock Slack end to end", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const signingSecret = "mock-signing-secret";
  const processing: Promise<void>[] = [];
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;
  let app: Server;
  let mock: Server;
  let mockUrl: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    workspaceId = await getDefaultWorkspaceId(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);

    // Stands in for the Next.js events route.
    app = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const result = await postSlackEvent(
        new NextRequest("http://localhost/api/slack/events", {
          method: "POST",
          headers: request.headers as Record<string, string>,
          body: Buffer.concat(chunks).toString(),
        }),
        (task) => processing.push(task()),
      );
      response.writeHead(result.status).end(await result.text());
    });
    mock = createSlackMock({ appUrl: await listen(app), signingSecret });
    mockUrl = await listen(mock);
    vi.stubEnv("SLACK_BASE_URL", mockUrl);
    vi.stubEnv("SLACK_SIGNING_SECRET", signingSecret);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("EMBEDDINGS_API_KEY", "");
  }, 15000);

  afterAll(async () => {
    app?.close();
    mock?.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
  });

  async function act(action: string, fields: Record<string, string> = {}) {
    const response = await fetch(`${mockUrl}/mock/${action}`, {
      method: "POST",
      body: new URLSearchParams(fields),
    });
    const result = (await response.json()) as { ts: string; status: number };
    expect(result.status).toBe(200);
    await Promise.all(processing);
    return result;
  }

  it("syncs history and processes signed events", async () => {
    const [owner] = await db
      .insert(schema.users)
      .values({
        email: "fiona@example.test",
        name: "Fiona",
        passwordHash: "!",
      })
      .returning();
    const [account] = await db
      .insert(schema.accounts)
      .values({
        workspaceId,
        name: "Acme",
        tier: "Startup",
        fdeOwnerId: owner.id,
      })
      .returning();
    const connectionId = await saveConnection({
      provider: "slack",
      externalAccountId: teamId,
      authType: "api_token",
      accessToken: botToken,
    });
    const channel = "C0ACME0001";
    const mapping = await createChannelMapping({
      connectionId,
      accountId: account.id,
      channelId: channel,
      name: "ext-acme",
    });
    if (typeof mapping === "string") throw new Error(mapping);
    const content = async () =>
      (
        await db
          .select()
          .from(schema.contextChunks)
          .where(eq(schema.contextChunks.accountId, account.id))
      )
        .map((chunk) => chunk.content)
        .join("\n");

    await act("verify");
    await syncChannel(mapping.id);
    expect(await content()).toContain("Fiona: Looking into it now @Casey");

    const user = "U0CUST0001";
    const root = await act("message", { channel, user, text: "Need exports" });
    const reply = await act("message", {
      channel,
      user,
      text: "By Friday",
      thread_ts: root.ts,
    });
    expect(await content()).toContain("Casey: Need exports\nCasey: By Friday");
    await act("edit", { channel, ts: reply.ts, text: "By Monday" });
    expect(await content()).toContain("Casey: By Monday");

    for (const reaction of ["rigour", "rigour_followup"])
      await act("reaction", {
        channel,
        ts: reply.ts,
        user: "U0FDE00001",
        reaction,
      });
    expect(await db.select().from(schema.asks)).toMatchObject([
      { title: "By Monday", accountId: account.id },
    ]);
    expect(await db.select().from(schema.activities)).toMatchObject([
      { kind: "Follow-up", authorId: owner.id },
    ]);

    await act("delete", { channel, ts: reply.ts });
    expect(await content()).not.toContain("By Monday");

    await expect(
      slackApi("auth.test", "xoxb-wrong-token"),
    ).rejects.toMatchObject({ code: "invalid_auth" });
  });

  it("keeps OAuth on the host the browser used when APP_URL is unset", async () => {
    const secret = "s".repeat(64);
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("SESSION_SECRET", secret);
    vi.stubEnv("SLACK_CLIENT_ID", "mock-client");
    vi.stubEnv("SLACK_CLIENT_SECRET", "mock-secret");
    const [user] = await db.select().from(schema.users);
    const session = `${SESSION_COOKIE}=${createSessionToken(user.id, secret)}`;
    // Next.js reports its own hostname in the URL, whatever the browser used.
    const browser = (path: string, cookie = session) =>
      new NextRequest(`http://localhost:3000${path}`, {
        headers: { host: "127.0.0.1:3000", cookie },
      });

    const started = await startSlackOAuth(browser("/api/slack/oauth/start"));
    const authorize = new URL(started.headers.get("location")!);
    const redirect = authorize.searchParams.get("redirect_uri");
    expect(redirect).toBe("http://127.0.0.1:3000/api/slack/oauth/callback");

    const state = authorize.searchParams.get("state")!;
    const finished = await finishSlackOAuth(
      browser(
        `/api/slack/oauth/callback?code=mock-code&state=${state}`,
        `${session}; rigour_slack_state=${state}`,
      ),
    );
    expect(finished.headers.get("location")).toBe(
      "http://127.0.0.1:3000/integrations?slack=connected",
    );

    vi.stubEnv("APP_URL", "https://crm.example.com");
    const configured = await startSlackOAuth(browser("/api/slack/oauth/start"));
    expect(
      new URL(configured.headers.get("location")!).searchParams.get(
        "redirect_uri",
      ),
    ).toBe("https://crm.example.com/api/slack/oauth/callback");
  });
});
