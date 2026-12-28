import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as embeddings from "@/lib/ai/embeddings";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { cluster, group } from "@/lib/patterns/cluster";
import { getPatterns, postPatterns } from "@/lib/patterns/handlers";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

const items = ["Export audit log", "Okta login loops"].flatMap((title, index) =>
  ["a", "b"].map((copy) => ({ id: `${index}${copy}`, title, text: "" })),
);

describe("Pattern grouping", () => {
  it("does not chain unrelated ends together", () => {
    const near = new Set(["0-1", "1-2"]);
    const groups = group(
      3,
      (a, b) => (near.has([a, b].sort().join("-")) ? 0.8 : 0),
      0.5,
    );
    expect(groups.map((members) => members.length).sort()).toEqual([1, 2]);
  });

  it("uses a model's embeddings, and title words when it has none", async () => {
    const embed = vi.spyOn(embeddings, "embedTexts").mockResolvedValueOnce({
      model: "ollama:test",
      // Disagrees with the titles, to show which one decided.
      vectors: [
        [1, 0],
        [0, 1],
        [1, 0],
        [0, 1],
      ],
    });
    expect(await cluster(items)).toEqual({
      method: "ollama:test",
      groups: [
        ["0a", "1a"],
        ["0b", "1b"],
      ],
    });
    embed.mockResolvedValueOnce({
      model: "ollama:test",
      vectors: [null, null, null, null],
    });
    expect(await cluster(items)).toEqual({
      method: "title words",
      groups: [
        ["0a", "0b"],
        ["1a", "1b"],
      ],
    });
    embed.mockRestore();
  });
});

describe.skipIf(!connectionString)("Cross-account patterns", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  const secret = "s".repeat(64);
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    workspaceId = await getDefaultWorkspaceId(db);
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("SESSION_SECRET", secret);
    vi.stubEnv("EMBEDDINGS_PROVIDER", "mock");
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  async function call(handler: typeof getPatterns, method = "GET") {
    const [user] = await db.select().from(schema.users);
    const response = await handler(
      new NextRequest("http://localhost/api/patterns", {
        method,
        headers: {
          "Content-Type": "application/json",
          Cookie: `${SESSION_COOKIE}=${createSessionToken(user.id, secret)}`,
        },
        body: method === "GET" ? undefined : "{}",
      }),
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  const account = async (name: string) =>
    (
      await db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.name, name))
    )[0];

  it("requires a session", async () => {
    const request = new NextRequest("http://localhost/api/patterns");
    expect((await getPatterns(request)).status).toBe(401);
  });

  it("finds one seeded theme across three accounts with its ARR", async () => {
    expect(await call(getPatterns)).toMatchObject({ ranAt: null, themes: [] });
    const { themes } = await call(postPatterns, "POST");
    expect(themes).toHaveLength(1);
    const [theme] = themes;
    expect(theme).toMatchObject({
      accountCount: 3,
      arr: 240000 + 120000 + 60000,
      accountsWithoutArr: 0,
    });
    expect(theme.open).toHaveLength(2);
    expect(theme.resolved).toHaveLength(1);
    expect(theme.resolved[0].workaround).toContain("nightly job");
    expect(theme.resolved[0].url).toContain("#ask-");
  });

  it("counts an account once and rolls up the records as they are now", async () => {
    const northstar = await account("Northstar Health");
    await db.insert(schema.asks).values({
      workspaceId,
      accountId: northstar.id,
      title: "Audit history export",
      kind: "Blocker",
      waitingOn: "Core Product",
      status: "Blocked",
      priority: "P0",
    });
    await db
      .update(schema.accounts)
      .set({ arr: 300000 })
      .where(eq(schema.accounts.id, northstar.id));
    const { themes } = await call(postPatterns, "POST");
    expect(themes[0]).toMatchObject({ accountCount: 3, arr: 480000 });
    expect(themes[0].open).toHaveLength(3);

    // Without a new run, an archived account still leaves the rollup.
    const meridian = await account("Meridian Logistics");
    await db
      .update(schema.accounts)
      .set({ archivedAt: new Date() })
      .where(eq(schema.accounts.id, meridian.id));
    const after = await call(getPatterns);
    expect(after.themes[0]).toMatchObject({ accountCount: 2, arr: 360000 });
  });

  it("leaves out asks that were turned down", async () => {
    await db
      .update(schema.asks)
      .set({ status: "Won't Do" })
      .where(eq(schema.asks.title, "Export telemetry audit history"));
    expect((await call(postPatterns, "POST")).themes).toEqual([]);
  });
});
