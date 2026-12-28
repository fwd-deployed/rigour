import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import {
  getAccountContext,
  postContextIndex,
  postContextSource,
} from "@/lib/context-index/handlers";
import { mockMarkdownUrl, mockRepoUrl } from "@/lib/context-index/mock";
import {
  addContextSource,
  indexAccount,
  listContextSources,
  removeContextSource,
} from "@/lib/context-index/store";
import { searchContext } from "@/lib/context-search";
import { deleteDeployment } from "@/lib/deployment-store";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Context indexing", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let accountId: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    [{ id: accountId }] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.name, "Northstar Health"));
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  const search = (query: string) => searchContext({ accountId, query });
  const chunkIds = async () =>
    (await db.select().from(schema.contextChunks)).map(({ id }) => id).sort();

  it("indexes repos, Markdown, and topology with source metadata", async () => {
    await db
      .update(schema.useCases)
      .set({ repoUrl: mockRepoUrl })
      .where(eq(schema.useCases.title, "Safety escalation evals"));
    await addContextSource(accountId, mockMarkdownUrl);

    expect(await indexAccount(accountId)).toEqual({ documents: 5, errors: [] });
    const results = await search("PrivateLink");
    expect(new Set(results.map(({ source }) => source))).toEqual(
      new Set(["github", "deployment"]),
    );
    expect(results.find(({ source }) => source === "github")).toMatchObject({
      sourceUrl: `${mockRepoUrl}/blob/main/docs/architecture.md`,
      useCaseId: expect.any(String),
    });
    expect((await search("safety regression"))[0]).toMatchObject({
      source: "markdown",
      sourceUrl: mockMarkdownUrl,
    });

    const before = await chunkIds();
    await indexAccount(accountId);
    expect(await chunkIds()).toEqual(before);
  });

  it("keeps the last copy on failure and drops removed sources", async () => {
    vi.stubEnv("CONTEXT_INDEX_MODE", "live");
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const before = await chunkIds();
    const [{ id }] = (await listContextSources(accountId)).sources;
    await db
      .update(schema.contextSources)
      .set({ url: "https://127.0.0.1/runbook.md" });
    const failed = await indexAccount(accountId);
    expect(failed.errors).toHaveLength(2);
    // The Markdown source's URL changed, so only its old copy is gone.
    expect((await chunkIds()).length).toBe(before.length - 1);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();

    await db.update(schema.contextSources).set({ url: mockMarkdownUrl });
    await indexAccount(accountId);
    expect(await removeContextSource(accountId, id)).toBe(true);
    expect(await search("safety regression")).toEqual([]);

    await db.update(schema.useCases).set({ repoUrl: null });
    const [deployment] = await db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.accountId, accountId));
    await deleteDeployment(deployment.id);
    await indexAccount(accountId);
    const left = await db
      .select()
      .from(schema.contextChunks)
      .where(eq(schema.contextChunks.accountId, accountId));
    expect(left.map(({ source }) => source)).toEqual(["deployment"]);
  });

  it("re-embeds unchanged documents when the model changes", async () => {
    vi.stubEnv("EMBEDDINGS_PROVIDER", "openai");
    vi.stubEnv("EMBEDDINGS_API_KEY", "key");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const { input } = JSON.parse(String(init.body)) as { input: string[] };
      const embedding = Array(schema.embeddingDimensions).fill(1);
      return Response.json({
        data: input.map((_, index) => ({ index, embedding })),
      });
    });
    vi.stubEnv("EMBEDDINGS_MODEL", "first");
    await indexAccount(accountId);
    const first = await chunkIds();
    await indexAccount(accountId);
    expect(await chunkIds()).toEqual(first);

    vi.stubEnv("EMBEDDINGS_MODEL", "second");
    await indexAccount(accountId);
    expect(await chunkIds()).toEqual(first);
    const rows = await db
      .select()
      .from(schema.contextChunks)
      .where(eq(schema.contextChunks.accountId, accountId));
    expect(new Set(rows.map((row) => row.embeddingModel))).toEqual(
      new Set(["openai:second"]),
    );
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("requires a session and validates sources", async () => {
    vi.stubEnv("SESSION_SECRET", "s".repeat(32));
    const [user] = await db.select().from(schema.users);
    const cookie = `${SESSION_COOKIE}=${createSessionToken(user.id, "s".repeat(32))}`;
    const context = { params: Promise.resolve({ id: accountId }) };
    const request = (body?: object, session = cookie, q = "region") =>
      new NextRequest(`http://localhost/api?q=${q}`, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", cookie: session },
        body: body && JSON.stringify(body),
      });

    for (const response of [
      await postContextIndex(request({}, "")),
      await getAccountContext(request(undefined, ""), context),
      await postContextSource(request({}, ""), context),
    ])
      expect(response.status).toBe(401);
    for (const url of [
      "http://example.com/a.md",
      "https://user:pass@example.com/a.md",
      "https://github.com/acme/app/blob/main/a.md",
    ])
      expect((await postContextSource(request({ url }), context)).status).toBe(
        400,
      );
    expect(
      (await postContextSource(request({ url: mockRepoUrl }), context)).status,
    ).toBe(201);
    const indexed = await postContextIndex(request({}));
    expect(await indexed.json()).toMatchObject({ errors: [] });
    const found = await getAccountContext(request(), context);
    expect((await found.json()).results.length).toBeGreaterThan(0);
    vi.unstubAllEnvs();
  });
});
