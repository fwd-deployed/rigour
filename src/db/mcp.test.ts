import { createHash, randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { embedTexts } from "@/lib/ai/embeddings";
import { deleteApiToken, postApiToken, postMcp } from "@/lib/mcp/handlers";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { sessionCookie } from "./auth-test-fixture";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;
const url = "http://localhost/api/mcp";

describe.skipIf(!connectionString)("MCP server", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let userId: string;
  let cookie: string;
  let token: string;
  let tokenId: string;
  let client: Client;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const target = new URL(connectionString!);
    target.pathname = `/${database}`;
    pool = new Pool({ connectionString: target.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("EMBEDDINGS_PROVIDER", "mock");
    [{ id: userId }] = await db.select().from(schema.users);
    cookie = await sessionCookie(db, userId, "admin");
    const created = await postApiToken(
      session("/api/settings/tokens", "POST", { name: "Test agent" }),
    );
    expect(created.status).toBe(201);
    ({ token, id: tokenId } = await created.json());
    client = await connect(token);
  }, 15000);

  afterAll(async () => {
    await client?.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  function session(path: string, method: string, body: object) {
    return new NextRequest(`http://localhost${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    });
  }

  async function connect(bearer: string) {
    const connected = new Client({ name: "test", version: "1" });
    await connected.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
        fetch: async (input, init) =>
          init?.method === "POST"
            ? postMcp(new NextRequest(input, init as object))
            : new Response(null, { status: 405 }),
      }),
    );
    return connected;
  }

  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const [{ text }] = result.content as { text: string }[];
    return result.isError ? { error: text } : JSON.parse(text);
  }

  it("lists the tools and marks which of them write", async () => {
    const { tools } = await client.listTools();
    expect(
      tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint]),
    ).toEqual([
      ["get_account_context", true],
      ["get_deployment_topology", true],
      ["search_context", true],
      ["create_ask", false],
      ["log_milestone", false],
    ]);
  });

  it("reads an account's topology and use case asks", async () => {
    const context = await call("get_account_context", {
      account: "northstar health",
    });
    expect(context.account.name).toBe("Northstar Health");
    const evals = context.useCases.find(
      (item: { title: string }) => item.title === "Safety escalation evals",
    );
    const open = await db
      .select()
      .from(schema.asks)
      .where(eq(schema.asks.useCaseId, evals.id));
    expect(evals.openAsks.length).toBe(
      open.filter((ask) => !["Done", "Won't Do"].includes(ask.status)).length,
    );

    const topology = await call("get_deployment_topology", {
      account: context.account.id,
    });
    expect(topology.deployments.length).toBeGreaterThan(0);
    expect(topology.deployments[0]).toHaveProperty("networkingStack");
    expect(topology.deployments[0]).toHaveProperty("connectors");
  });

  it("searches records in one account", async () => {
    const { results } = await call("search_context", {
      query: "safety escalation",
      account: "Northstar Health",
    });
    expect(results.length).toBeGreaterThan(0);
    expect(JSON.stringify(results)).toContain("Safety escalation evals");
    const none = await call("search_context", { query: "zzzqqq" });
    expect(none.results).toEqual([]);
  });

  it("creates an ask and logs a milestone as the token's owner", async () => {
    const { ask } = await call("create_ask", {
      account: "Northstar Health",
      useCase: "Safety escalation evals",
      title: "Expose retry limits",
    });
    expect(ask).toMatchObject({
      status: "Open",
      kind: "Delivery Task",
      waitingOn: "FDE",
      priority: "P2",
    });
    expect(ask.useCaseId).toBeTruthy();

    const { activity } = await call("log_milestone", {
      account: "Northstar Health",
      summary: "Retry limits shipped",
      occurredAt: "2026-03-02T10:00:00Z",
    });
    const [stored] = await db
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.id, activity.id));
    expect(stored).toMatchObject({ kind: "Milestone", authorId: userId });
  });

  it("explains a reference or value it can't use, and writes nothing", async () => {
    const before = await db.select().from(schema.asks);
    const unknown = await call("create_ask", {
      account: "Nobody",
      title: "x",
    });
    expect(unknown.error).toContain("Northstar Health");
    const otherUseCase = await call("create_ask", {
      account: "Northstar Health",
      useCase: "Nothing",
      title: "x",
    });
    expect(otherUseCase.error).toContain('No use cases match "Nothing"');
    const long = await call("create_ask", {
      account: "Northstar Health",
      title: "x".repeat(121),
    });
    expect(long.error).toBeTruthy();
    expect(await db.select().from(schema.asks)).toHaveLength(before.length);
  });

  it("refuses a blank account or use case instead of widening scope", async () => {
    const before = await db.select().from(schema.asks);
    for (const blank of ["", "  "]) {
      const found = await call("search_context", {
        query: "safety",
        account: blank,
      });
      expect(found.error).toContain("account is blank");
      const made = await call("create_ask", {
        account: "Northstar Health",
        useCase: blank,
        title: "x",
      });
      expect(made.error).toContain("use case is blank");
    }
    expect(await db.select().from(schema.asks)).toHaveLength(before.length);
  });

  async function issue(body: object) {
    const response = await postApiToken(
      session("/api/settings/tokens", "POST", { name: "Scoped", ...body }),
    );
    return { status: response.status, ...(await response.json()) };
  }

  const initialize = (bearer: string) =>
    postMcp(
      new NextRequest(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );

  it("lets a read-only token read but not record", async () => {
    const created = await issue({ scopes: ["read"] });
    expect(created).toMatchObject({ status: 201, scopes: ["read"] });
    const reader = await connect(created.token);
    const asksBefore = await db.select().from(schema.asks);
    const activitiesBefore = await db.select().from(schema.activities);
    const read = await reader.callTool({
      name: "get_account_context",
      arguments: { account: "Northstar Health" },
    });
    expect(read.isError).toBeFalsy();
    for (const [name, args] of [
      ["create_ask", { title: "Nope" }],
      ["log_milestone", { summary: "Nope" }],
    ] as const) {
      const result = await reader.callTool({
        name,
        arguments: { account: "Northstar Health", ...args },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("write scope");
    }
    expect(await db.select().from(schema.asks)).toEqual(asksBefore);
    expect(await db.select().from(schema.activities)).toEqual(activitiesBefore);
    await reader.close();
  });

  it("lets a demoted token owner read but not write", async () => {
    await db
      .update(schema.workspaceMembers)
      .set({ role: "viewer" })
      .where(eq(schema.workspaceMembers.userId, userId));
    try {
      const read = await client.callTool({
        name: "get_account_context",
        arguments: { account: "Northstar Health" },
      });
      expect(read.isError).toBeFalsy();
      for (const [name, args] of [
        ["create_ask", { title: "Blocked" }],
        ["log_milestone", { summary: "Blocked" }],
      ] as const) {
        const result = await client.callTool({
          name,
          arguments: { account: "Northstar Health", ...args },
        });
        expect(result.isError).toBe(true);
        expect(result.content).toEqual([
          { type: "text", text: expect.stringContaining("Forbidden") },
        ]);
      }
    } finally {
      await db
        .update(schema.workspaceMembers)
        .set({ role: "admin" })
        .where(eq(schema.workspaceMembers.userId, userId));
    }
  });

  it("refuses an expired token", async () => {
    const created = await issue({ expiresInDays: 30 });
    expect(created).toMatchObject({ status: 201, expired: false });
    expect(Date.parse(created.expiresAt)).toBeGreaterThan(Date.now());
    expect((await initialize(created.token)).status).toBe(200);
    await db
      .update(schema.apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.apiTokens.id, created.id));
    expect((await initialize(created.token)).status).toBe(401);
  });

  it("refuses a removed member's token", async () => {
    const created = await issue({});
    expect((await initialize(created.token)).status).toBe(200);
    const members = await db.delete(schema.workspaceMembers).returning();
    try {
      expect((await initialize(created.token)).status).toBe(401);
    } finally {
      await db.insert(schema.workspaceMembers).values(members);
    }
  });

  it("rejects unknown scopes and lifetimes", async () => {
    for (const body of [
      { scopes: [] },
      { scopes: ["write"] },
      { scopes: ["read", "admin"] },
      { scopes: "read" },
      { expiresInDays: 0 },
      { expiresInDays: 1.5 },
      { expiresInDays: "30" },
      { expiresInDays: 3651 },
    ])
      expect((await issue(body)).status).toBe(400);
  });

  it("keeps a token and its searches inside its own workspace", async () => {
    const [other] = await db
      .insert(schema.workspaces)
      .values({ name: "Other workspace", slug: "other" })
      .returning();
    await db
      .insert(schema.workspaceMembers)
      .values({ workspaceId: other.id, userId, role: "member" });
    const [account] = await db
      .insert(schema.accounts)
      .values({
        workspaceId: other.id,
        name: "Northstar Health",
        tier: "Startup",
        fdeOwnerId: userId,
      })
      .returning();
    const vector = (await embedTexts(["quokkaledger"])).vectors[0];
    await db.insert(schema.contextChunks).values({
      workspaceId: other.id,
      accountId: account.id,
      source: "slack",
      sourceId: "other",
      content: "quokkaledger",
      embedding: vector,
    });
    const theirs = `rgr_${"b".repeat(43)}`;
    await db.insert(schema.apiTokens).values({
      workspaceId: other.id,
      userId,
      name: "Theirs",
      tokenHash: createHash("sha256").update(theirs).digest("hex"),
      scopes: ["read"],
    });

    const mine = (await issue({})).token;
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    try {
      const search = async (bearer: string) => {
        const connected = await connect(bearer);
        const result = await connected.callTool({
          name: "search_context",
          arguments: { query: "quokkaledger", account: "Northstar Health" },
        });
        await connected.close();
        expect(result.isError).toBeFalsy();
        return JSON.stringify(result.content);
      };
      expect(await search(theirs)).toContain("quokkaledger");
      expect(await search(mine)).not.toContain("quokkaledger");
    } finally {
      vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    }
  });

  it("refuses unknown, foreign-origin, and revoked credentials", async () => {
    const post = (headers: Record<string, string>) =>
      postMcp(new NextRequest(url, { method: "POST", headers, body: "{}" }));
    expect((await post({})).status).toBe(401);
    expect(
      (await post({ Authorization: `Bearer rgr_${"a".repeat(43)}` })).status,
    ).toBe(401);
    expect((await post({ Cookie: cookie })).status).toBe(401);
    expect(
      (
        await post({
          Authorization: `Bearer ${token}`,
          Origin: "https://evil.example",
          Host: "localhost",
        })
      ).status,
    ).toBe(403);
    const [stored] = await db.select().from(schema.apiTokens);
    expect(stored.tokenHash).not.toContain(token);
    expect(stored.lastUsedAt).toBeTruthy();

    const [adminUser] = await db
      .insert(schema.users)
      .values({
        name: "Another Admin",
        email: "other-admin@example.test",
        passwordHash: "fixture",
      })
      .returning();
    const otherCookie = await sessionCookie(db, adminUser.id, "admin");
    const revoked = await deleteApiToken(
      new NextRequest(`http://localhost/api/settings/tokens/${tokenId}`, {
        method: "DELETE",
        headers: { Cookie: otherCookie, "Content-Type": "application/json" },
        body: "{}",
      }),
      { params: Promise.resolve({ id: tokenId }) },
    );
    expect(revoked.status).toBe(200);
    await expect(connect(token)).rejects.toThrow();
  });
});
