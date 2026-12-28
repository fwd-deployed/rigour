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
import { processNextJob } from "@/lib/job-worker";
import { preCallBrief, triageBrief } from "@/lib/briefs/content";
import {
  formatBrief,
  sendBrief,
  sendDuePreCallBriefs,
  sendMondayTriage,
} from "@/lib/briefs/deliver";
import { formatReply } from "@/lib/slack-bot";
import { syncCalendar } from "@/lib/calendar/store";
import { postSlackEvent } from "@/lib/slack-handlers";
import { syncChannel } from "@/lib/slack-ingest";
import { createChannelMapping } from "@/lib/slack-store";
import { botToken, teamId } from "../../mock-slack/fixtures";
import { createSlackMock } from "../../mock-slack/server";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!connectionString)("Slack bot and briefs", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const signingSecret = "mock-signing-secret";
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;
  let app: Server;
  let mock: ReturnType<typeof createSlackMock>;
  let mockUrl: string;
  let connectionId: string;
  let accountId: string;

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
      );
      response.writeHead(result.status).end(await result.text());
    });
    mock = createSlackMock({ appUrl: await listen(app), signingSecret });
    mockUrl = await listen(mock);
    vi.stubEnv("SLACK_BASE_URL", mockUrl);
    vi.stubEnv("SLACK_SIGNING_SECRET", signingSecret);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("EMBEDDINGS_API_KEY", "");
    vi.stubEnv("EMBEDDINGS_PROVIDER", "mock");
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("APP_URL", "http://rigour.test");
    await seedDatabase(db);
    connectionId = await saveConnection({
      provider: "slack",
      externalAccountId: teamId,
      authType: "api_token",
      accessToken: botToken,
    });
    [{ id: accountId }] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.name, "Northstar Health"));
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
    await processNextJob(workspaceId);
    return result;
  }

  const posted = async () => {
    const { messages } = (await (
      await fetch(`${mockUrl}/api/conversations.history`, {
        method: "POST",
        headers: { Authorization: `Bearer ${botToken}` },
        body: new URLSearchParams({ channel: "G0DEAL0001" }),
      })
    ).json()) as { messages: { ts: string; reply_count?: number }[] };
    return messages;
  };
  const dms = () => mock.directMessages.splice(0);

  async function replies(channel: string, ts: string) {
    const response = await fetch(`${mockUrl}/api/conversations.replies`, {
      method: "POST",
      headers: { Authorization: `Bearer ${botToken}` },
      body: new URLSearchParams({ channel, ts }),
    });
    const { messages } = (await response.json()) as {
      messages: { text: string }[];
    };
    return messages.slice(1).map((message) => message.text);
  }

  const maya = "U0FDE00002";

  it("answers DMs and internal mentions with citations", async () => {
    await createChannelMapping({
      connectionId,
      accountId,
      channelId: "G0DEAL0001",
      name: "acme-internal",
    });
    await act("dm", { user: maya, text: "What is blocked?" });
    const [answer] = dms();
    expect(answer.channel).toBe("D0FDE00002");
    expect(answer.text).toContain("According to the indexed context");
    expect(answer.text).toContain("Sources:\n[1] <http://rigour.test/");

    const { ts } = await act("mention", {
      channel: "G0DEAL0001",
      user: maya,
      text: "What is deployed?",
    });
    const thread = await replies("G0DEAL0001", ts);
    expect(thread).toHaveLength(1);
    expect(thread[0]).toContain("Sources:");
    expect((await posted()).length).toBeGreaterThan(0);
  });

  it("never posts answers where a customer can read them", async () => {
    const channel = "C0ACME0001";
    const mapping = await createChannelMapping({
      connectionId,
      accountId,
      channelId: channel,
      name: "ext-acme",
    });
    if (typeof mapping === "string") throw new Error(mapping);
    const { ts } = await act("mention", {
      channel,
      user: maya,
      text: "What is deployed?",
    });
    expect(await replies(channel, ts)).toEqual([]);
    expect(dms()).toHaveLength(1);

    // A customer, and a workspace member without a Rigour login.
    for (const user of ["U0CUST0001", "U0FDE00001"]) {
      await act("mention", { channel, user, text: "What is blocked?" });
      await act("dm", { user, text: "What is blocked?" });
    }
    expect(dms()).toEqual([]);
    await syncChannel(mapping.id);
  });

  it("answers mentions in unmapped channels by DM only", async () => {
    await db.delete(schema.slackChannels);
    const { ts } = await act("mention", {
      channel: "C0BETA0001",
      user: maya,
      text: "What is deployed?",
    });
    expect(await replies("C0BETA0001", ts)).toEqual([]);
    expect(dms()).toHaveLength(1);
  });

  it("does not widen the scope of an archived account's channel", async () => {
    const archive = (archivedAt: Date | null) =>
      db
        .update(schema.accounts)
        .set({ archivedAt })
        .where(eq(schema.accounts.id, accountId));
    await createChannelMapping({
      connectionId,
      accountId,
      channelId: "G0DEAL0001",
      name: "acme-internal",
    });
    await archive(new Date());
    const { ts } = await act("mention", {
      channel: "G0DEAL0001",
      user: maya,
      text: "What is blocked?",
    });
    const thread = await replies("G0DEAL0001", ts);
    await archive(null);
    expect(thread).toEqual([expect.stringContaining("account is archived")]);
  });

  it("keeps brief links valid across calendar syncs", async () => {
    const ids = async () =>
      (await db.select().from(schema.calendarEvents))
        .map((event) => event.id)
        .sort();
    await syncCalendar(workspaceId, null);
    const first = await ids();
    await syncCalendar(workspaceId, null);
    expect(first.length).toBeGreaterThan(0);
    expect(await ids()).toEqual(first);
  });

  it("sends briefs past a revoked installation", async () => {
    const revoked = await saveConnection({
      provider: "slack",
      externalAccountId: "T0REVOKED",
      authType: "api_token",
      accessToken: "xoxb-revoked-000000",
    });
    // Listed first, like an older installation.
    await db
      .update(schema.integrationConnections)
      .set({ createdAt: new Date(0) })
      .where(eq(schema.integrationConnections.id, revoked));
    expect(
      await sendBrief({ title: "Hi", sections: [] }, "maya@rigour.example"),
    ).toBe(true);
    // An unknown recipient must not abort a scheduled run.
    expect(
      await sendBrief({ title: "Hi", sections: [] }, "nobody@rigour.example"),
    ).toBe(false);
    expect(dms()).toHaveLength(1);
    await db
      .delete(schema.integrationConnections)
      .where(eq(schema.integrationConnections.id, revoked));
  });

  it("shows Slack drafts and how to save them", () => {
    const text = formatReply({
      answer: "I drafted this for your approval.",
      citations: [],
      drafts: [
        {
          type: "ask",
          body: { title: "Rotate <cert>" },
          accountName: null,
          useCaseTitle: null,
        },
      ],
    });
    expect(text).toContain("• Rotate &lt;cert&gt;");
    expect(text).toContain("send the same request");
    expect(text).not.toContain("for your approval");
  });

  it("renders a pre-call brief and sends it once", async () => {
    const now = new Date();
    await syncCalendar(workspaceId, null, now);
    await db.insert(schema.asks).values({
      workspaceId,
      accountId,
      title: "VPC quota",
      kind: "Blocker",
      waitingOn: "Customer",
      status: "Open",
      priority: "P0",
    });
    const [event] = await db
      .select()
      .from(schema.calendarEvents)
      .where(eq(schema.calendarEvents.externalId, "mocknorthstar"));
    const brief = (await preCallBrief(event.id, now))!;
    const section = (heading: string) =>
      brief.sections
        .find((item) => item.heading === heading)!
        .items.map((item) => item.text)
        .join("\n");
    expect(section("Attendees")).toContain("Priya");
    expect(section("Use case")).toMatch(/— \w+, go-live/);
    expect(section("Deployment topology")).toContain("Networking:");
    expect(section("Deployment topology")).toContain(". Connectors:");
    expect(section("Deployment topology")).not.toContain("..");
    expect(section("Open blockers")).toContain("waiting on");
    expect(section("Recent Slack context")).toContain("Looking into it now");
    expect(
      brief.sections.find((item) => item.heading === "Suggested agenda")!.items,
    ).toHaveLength(3);

    const early = new Date(+event.startsAt - 16 * 60_000);
    expect(await sendDuePreCallBriefs(early)).toBe(0);
    const due = new Date(+event.startsAt - 15 * 60_000);
    expect(await sendDuePreCallBriefs(due)).toBe(1);
    expect(await sendDuePreCallBriefs(due)).toBe(0);
    const [message] = dms();
    expect(message.channel).toBe("D0FDE00002");
    expect(message.text).toContain("*Deployment topology*");
  });

  it("sends the triage digest once on Monday mornings", async () => {
    const monday = new Date("2030-01-07T09:00:00Z");
    expect(await sendMondayTriage(new Date("2030-01-08T09:00:00Z"))).toBe(0);
    expect(await sendMondayTriage(new Date("2030-01-07T07:00:00Z"))).toBe(0);
    expect(await sendMondayTriage(monday)).toBe(1);
    expect(await sendMondayTriage(monday)).toBe(0);
    expect(dms()[0].text).toContain("*Overdue follow-ups*");
    const brief = await triageBrief();
    expect(brief.sections.map((item) => item.heading)).toEqual([
      "At-risk use cases",
      "Newly quiet accounts",
      "Overdue follow-ups",
      "Product feedback",
    ]);
    expect(formatBrief({ title: "<!channel>", sections: [] })).toBe(
      "*&lt;!channel&gt;*",
    );
  });
});
