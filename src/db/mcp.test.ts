import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { deleteApiToken, postApiToken, postMcp } from "@/lib/mcp/handlers";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;
const url = "http://localhost/api/mcp";

describe.skipIf(!connectionString)("MCP server", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const secret = "s".repeat(64);
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let userId: string;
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
    vi.stubEnv("SESSION_SECRET", secret);
    [{ id: userId }] = await db.select().from(schema.users);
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
        Cookie: `${SESSION_COOKIE}=${createSessionToken(userId, secret)}`,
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

  it("refuses unknown, foreign-origin, and revoked credentials", async () => {
    const post = (headers: Record<string, string>) =>
      postMcp(new NextRequest(url, { method: "POST", headers, body: "{}" }));
    expect((await post({})).status).toBe(401);
    expect(
      (await post({ Authorization: `Bearer rgr_${"a".repeat(43)}` })).status,
    ).toBe(401);
    const cookie = `${SESSION_COOKIE}=${createSessionToken(userId, secret)}`;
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

    const revoked = await deleteApiToken(
      session(`/api/settings/tokens/${tokenId}`, "DELETE", {}),
      { params: Promise.resolve({ id: tokenId }) },
    );
    expect(revoked.status).toBe(200);
    await expect(connect(token)).rejects.toThrow();
  });
});
