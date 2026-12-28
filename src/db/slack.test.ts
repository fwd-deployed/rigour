import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { searchContext } from "@/lib/context-search";
import { saveConnection } from "@/lib/integration-store";
import { handleSlackEvent } from "@/lib/slack-events";
import { syncChannel } from "@/lib/slack-ingest";
import {
  createChannelMapping,
  deleteChannelMapping,
  listChannelMappings,
  listSlackConnections,
  renameChannel,
  saveChannelCursor,
} from "@/lib/slack-store";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getCurrentWorkspaceId, getDefaultWorkspaceId } from "./workspaces";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Slack ingestion and capture", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;

  // Slack's side of the conversation, keyed by thread root.
  const base = Math.floor(Date.now() / 1000) - 3600;
  const root = `${base}.000100`;
  const reply = `${base + 60}.000200`;
  let thread = [
    { ts: root, user: "UFDE", text: "Kickoff with <@UCUST>" },
    {
      ts: reply,
      thread_ts: root,
      user: "UCUST",
      text: "Firewall blocks <https://api.example.com|our API> &amp; SSO",
    },
  ];
  const slackUsers: Record<string, object> = {
    UFDE: {
      id: "UFDE",
      team_id: "T1",
      real_name: "Fiona",
      profile: { email: "FDE@rigour.example" },
    },
    UCUST: { id: "UCUST", team_id: "T2", real_name: "Casey" },
  };

  async function setup(channelId: string) {
    const [owner] = await db.select().from(schema.users).limit(1);
    const [account] = await db
      .insert(schema.accounts)
      .values({
        workspaceId,
        name: channelId,
        tier: "Startup",
        fdeOwnerId: owner.id,
      })
      .returning();
    const connectionId = await saveConnection({
      provider: "slack",
      externalAccountId: "T1",
      authType: "api_token",
      accessToken: "xoxb-test",
    });
    const mapping = await createChannelMapping({
      connectionId,
      channelId,
      name: channelId,
      accountId: account.id,
    });
    if (typeof mapping === "string") throw new Error(mapping);
    return { account, connectionId, mappingId: mapping.id };
  }

  const post = (channel: string, ts = root) =>
    handleSlackEvent({
      team_id: "T1",
      event: { type: "message", channel, ts },
    });

  const chunksFor = (accountId: string) =>
    db
      .select()
      .from(schema.contextChunks)
      .where(eq(schema.contextChunks.accountId, accountId));

  async function slack(url: string | URL, init?: RequestInit) {
    const method = String(url).split("/api/")[1];
    const params = Object.fromEntries(init!.body as URLSearchParams);
    const responses: Record<string, () => object> = {
      "users.info": () => ({ user: slackUsers[params.user] }),
      // One message per page.
      "conversations.replies": () => {
        const page = Number(params.cursor ?? 0);
        return {
          messages: thread.slice(page, page + 1),
          response_metadata: {
            next_cursor: page + 1 < thread.length ? String(page + 1) : "",
          },
        };
      },
      "conversations.history": () => ({
        messages: [{ ...thread[0], latest_reply: reply }],
      }),
      "chat.getPermalink": () => ({
        permalink: `https://slack.example/${params.message_ts}`,
      }),
    };
    return Response.json({ ok: true, ...responses[method]() });
  }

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
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("EMBEDDINGS_API_KEY", "");
    vi.stubGlobal("fetch", slack);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
  });

  it("ingests mapped threads and captures reactions once", async () => {
    const [fde, owner] = await db
      .insert(schema.users)
      .values(
        ["fde", "owner"].map((name) => ({
          email: `${name}@rigour.example`,
          name,
          passwordHash: "!",
        })),
      )
      .returning();
    await db.insert(schema.workspaceMembers).values(
      [fde, owner].map(({ id: userId }) => ({
        workspaceId,
        userId,
        role: "member" as const,
      })),
    );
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
      externalAccountId: "T1",
      authType: "api_token",
      accessToken: "xoxb-test",
    });
    const message = (extra: object = {}) =>
      handleSlackEvent({
        team_id: "T2",
        authorizations: [{ team_id: "T1" }],
        event: {
          type: "message",
          channel: "C1",
          ts: reply,
          thread_ts: root,
          ...extra,
        },
      });
    const react = (reaction: string, user = "UFDE", channel = "C1") =>
      handleSlackEvent({
        team_id: "T1",
        event: {
          type: "reaction_added",
          reaction,
          user,
          item: { type: "message", channel, ts: reply },
        },
      });
    const chunks = () => db.select().from(schema.contextChunks);
    const current = () =>
      db.query.accounts.findFirst({
        where: eq(schema.accounts.id, account.id),
      });

    await message();
    await react("rigour");
    expect(await chunks()).toEqual([]);
    expect(await db.$count(schema.asks)).toBe(0);

    const mapping = await createChannelMapping({
      connectionId,
      channelId: "C1",
      name: "acme-shared",
      accountId: account.id,
    });
    if (typeof mapping === "string") throw new Error(mapping);
    expect(
      await createChannelMapping({
        connectionId,
        channelId: "C1",
        name: "acme-shared",
        accountId: account.id,
      }),
    ).toBe("already_mapped");

    await Promise.all([message(), message(), syncChannel(mapping.id)]);
    const [chunk, ...rest] = await chunks();
    expect(rest).toEqual([]);
    expect(chunk).toMatchObject({
      accountId: account.id,
      connectionId,
      source: "slack",
      sourceId: `C1:${root}`,
      sourceUrl: `https://slack.example/${root}`,
      embedding: null,
      content:
        "Fiona: Kickoff with @Casey\nCasey: Firewall blocks our API (https://api.example.com) & SSO",
    });
    expect((await current())!.lastActivityAt!.getTime()).toBe(
      Math.floor(Number(reply) * 1000),
    );
    expect((await listSlackConnections())[0].syncCursors).toEqual({
      C1: reply,
    });
    expect(
      await searchContext({
        accountId: account.id,
        query: "firewall",
        embedding: Array<number>(schema.embeddingDimensions).fill(1),
      }),
    ).toHaveLength(1);

    await react("eyes");
    await react("rigour", "UCUST");
    expect(await db.$count(schema.asks)).toBe(0);
    await Promise.all([react("rigour"), react("rigour")]);
    const [ask, ...duplicates] = await db.select().from(schema.asks);
    expect(duplicates).toEqual([]);
    expect(ask).toMatchObject({
      accountId: account.id,
      title: "Firewall blocks our API (https://api.example.com) & SSO",
      kind: "Delivery Task",
      status: "Open",
      externalUrl: `https://slack.example/${reply}`,
      tags: ["slack"],
    });
    expect(ask.description).toContain("Casey in #acme-shared");

    await react("rigour_followup");
    await react("rigour_followup");
    const followups = await db.select().from(schema.activities);
    expect(followups).toHaveLength(1);
    expect(followups[0]).toMatchObject({
      kind: "Follow-up",
      authorId: fde.id,
      completedAt: null,
    });
    await db.delete(schema.asks).where(eq(schema.asks.id, ask.id));
    await react("rigour");
    expect(await db.$count(schema.asks)).toBe(1);

    thread = [thread[0]];
    await message({
      subtype: "message_deleted",
      ts: undefined,
      thread_ts: undefined,
      previous_message: { ts: reply, thread_ts: root },
    });
    expect((await chunks())[0].content).toBe("Fiona: Kickoff with @Casey");

    await db
      .update(schema.accounts)
      .set({ archivedAt: new Date() })
      .where(eq(schema.accounts.id, account.id));
    thread[0].text = "Changed while archived";
    await message();
    expect((await chunks())[0].content).toBe("Fiona: Kickoff with @Casey");

    expect(await deleteChannelMapping(mapping.id)).toBe(true);
    expect(await chunks()).toEqual([]);
    expect((await listSlackConnections())[0].syncCursors).toEqual({});
    expect(await db.$count(schema.asks)).toBe(1);
  });

  it("keeps another account's retained copy of a shared thread", async () => {
    const { account } = await setup("CSHARED");
    const other = await setup("COTHER");
    await db.insert(schema.contextChunks).values({
      workspaceId,
      accountId: other.account.id,
      source: "slack",
      sourceId: `CSHARED:${root}`,
      content: "retained",
    });
    await post("CSHARED");
    expect(await chunksFor(account.id)).toHaveLength(1);
    expect(await chunksFor(other.account.id)).toHaveLength(1);
  });

  it("fetches Slack and embeddings outside a workspace transaction", async () => {
    const { account } = await setup("CNETWORK");
    const previousProvider = process.env.EMBEDDINGS_PROVIDER;
    vi.stubEnv("EMBEDDINGS_PROVIDER", "ollama");
    const networkScopes: (string | undefined)[] = [];
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      networkScopes.push(getCurrentWorkspaceId());
      if (String(url).endsWith("/api/embed"))
        return Response.json({ embeddings: [[1]] });
      return slack(url, init);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await post("CNETWORK");
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/embed"),
        expect.anything(),
      );
      expect(networkScopes.every((id) => id === undefined)).toBe(true);
      expect((await chunksFor(account.id))[0]).toMatchObject({
        workspaceId,
        embeddingModel: expect.stringMatching(/^ollama:/),
      });
    } finally {
      vi.stubEnv("EMBEDDINGS_PROVIDER", previousProvider);
      vi.stubGlobal("fetch", slack);
    }
  });

  it("waits for another PostgreSQL session before fetching the same thread", async () => {
    const channel = "CLOCKED";
    const { account } = await setup(channel);
    const blocked = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const oldThread = thread;
    let pause = true;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      if (pause && String(url).endsWith("/api/chat.getPermalink")) {
        pause = false;
        blocked.resolve();
        await resume.promise;
      }
      return slack(url, init);
    });
    const first = post(channel);
    let second: Promise<void> | undefined;
    try {
      await blocked.promise;
      thread = [{ ...thread[0], text: "New snapshot" }];
      second = post(channel);
      await vi.waitFor(async () => {
        const { rowCount } = await pool.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
        );
        expect(rowCount).toBe(1);
      });
      resume.resolve();
      await Promise.all([first, second]);
      expect((await chunksFor(account.id))[0].content).toContain(
        "New snapshot",
      );
    } finally {
      resume.resolve();
      await Promise.allSettled([first, second]);
      thread = oldThread;
      vi.stubGlobal("fetch", slack);
    }
  });

  it("fails ingestion without writing if PostgreSQL drops the thread lock during fetch", async () => {
    const channel = "CDROPPED";
    const { account } = await setup(channel);
    const blocked = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith("/api/chat.getPermalink")) {
        blocked.resolve();
        await resume.promise;
      }
      return slack(url, init);
    });
    const pending = post(channel);
    try {
      await blocked.promise;
      const connection = await pool.query<{ terminated: boolean }>(
        "SELECT pg_terminate_backend(pid, 1000) AS terminated FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
      );
      expect(connection.rows).toEqual([{ terminated: true }]);
      resume.resolve();
      await expect(pending).rejects.toThrow(/terminating connection/);
      expect(await chunksFor(account.id)).toEqual([]);
      await post(channel);
      expect(await chunksFor(account.id)).toHaveLength(1);
    } finally {
      resume.resolve();
      await Promise.allSettled([pending]);
      vi.stubGlobal("fetch", slack);
    }
  });

  it("follows a channel that Slack gives a new ID", async () => {
    const { account, mappingId } = await setup("GOLD");
    await syncChannel(mappingId);
    await handleSlackEvent({
      team_id: "T1",
      event: {
        type: "channel_id_changed",
        old_channel_id: "GOLD",
        new_channel_id: "CNEW",
      },
    });
    await post("CNEW");
    const rows = await chunksFor(account.id);
    expect(rows.map((row) => row.sourceId)).toEqual([`CNEW:${root}`]);
    const [connection] = await listSlackConnections();
    expect(connection.syncCursors).toHaveProperty("CNEW");
    expect(connection.syncCursors).not.toHaveProperty("GOLD");
  });

  it("lists mappings of archived accounts so they can be removed", async () => {
    const { account, mappingId } = await setup("CARCHIVED");
    await db
      .update(schema.accounts)
      .set({ archivedAt: new Date() })
      .where(eq(schema.accounts.id, account.id));
    expect(await listChannelMappings()).toContainEqual(
      expect.objectContaining({ id: mappingId }),
    );
    expect(await deleteChannelMapping(mappingId)).toBe(true);
  });

  it("drops a capture whose mapping is removed mid-lookup", async () => {
    const { mappingId } = await setup("CGONE");
    const before = await db.$count(schema.asks);
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith("chat.getPermalink"))
        await deleteChannelMapping(mappingId);
      return slack(url, init);
    });
    await handleSlackEvent({
      team_id: "T1",
      event: {
        type: "reaction_added",
        reaction: "rigour",
        user: "UFDE",
        item: { type: "message", channel: "CGONE", ts: root },
      },
    });
    vi.stubGlobal("fetch", slack);
    expect(await db.$count(schema.asks)).toBe(before);
    expect(await listChannelMappings()).not.toContainEqual(
      expect.objectContaining({ id: mappingId }),
    );
  });

  it("leaves no cursor for a removed mapping", async () => {
    const { mappingId } = await setup("CCURSOR");
    await Promise.all([
      saveChannelCursor(mappingId, "CCURSOR", "2"),
      deleteChannelMapping(mappingId),
    ]);
    await saveChannelCursor(mappingId, "CCURSOR", "3");
    const [connection] = await listSlackConnections();
    expect(connection.syncCursors).not.toHaveProperty("CCURSOR");
  });

  it("saves no cursor for a channel ID that changed mid-sync", async () => {
    const { connectionId, mappingId } = await setup("GBEFORE");
    await renameChannel(connectionId, "GBEFORE", "CAFTER");
    await saveChannelCursor(mappingId, "GBEFORE", "2");
    const [connection] = await listSlackConnections();
    expect(connection.syncCursors).not.toHaveProperty("CAFTER");
  });
});
