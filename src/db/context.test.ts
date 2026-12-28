import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { searchContext } from "@/lib/context-search";
import { updateUseCase } from "@/lib/use-case-store";
import {
  getConnectionTokens,
  saveConnection,
  setSyncCursor,
} from "@/lib/integration-store";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId, withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;

function embedding(x: number, y: number) {
  return [x, y, ...Array<number>(schema.embeddingDimensions - 2).fill(0)];
}

describe.skipIf(!connectionString)("integration context storage", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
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
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
  });

  async function fixtures() {
    const [user] = await db
      .insert(schema.users)
      .values({
        email: `${randomUUID()}@rigour.example`,
        name: "FDE",
        passwordHash: "!",
      })
      .returning();
    const [account, other] = await db
      .insert(schema.accounts)
      .values(
        ["Acme", "Globex"].map((name) => ({
          workspaceId,
          name,
          tier: "Startup" as const,
          fdeOwnerId: user.id,
        })),
      )
      .returning();
    const [useCase] = await db
      .insert(schema.useCases)
      .values({
        workspaceId,
        accountId: account.id,
        title: "Rollout",
        stage: "Building",
        fdeOwnerId: user.id,
      })
      .returning();
    return { account, other, useCase };
  }

  function chunk(
    accountId: string,
    content: string,
    vector: number[],
    extra: Partial<schema.NewContextChunk> = {},
  ): schema.NewContextChunk {
    return {
      workspaceId,
      accountId,
      content,
      embedding: vector,
      source: "slack",
      sourceId: randomUUID(),
      ...extra,
    };
  }

  it("stores tokens encrypted and keeps cursors across reconnects", async () => {
    const credentials = {
      provider: "slack",
      externalAccountId: "T123",
      authType: "oauth" as const,
      accessToken: "access-one",
      refreshToken: "refresh-one",
      tokenExpiresAt: new Date("2030-01-01"),
      scopes: ["channels:history"],
    };
    const id = await saveConnection(credentials);
    const [stored] = await db.select().from(schema.integrationConnections);
    expect(JSON.stringify(stored)).not.toMatch(/access-one|refresh-one/);

    await setSyncCursor(id, "C1", "100");
    await setSyncCursor(id, "C2", "200");
    expect(await setSyncCursor(id, "C1", "300")).toEqual({
      C1: "300",
      C2: "200",
    });

    expect(
      await saveConnection({
        ...credentials,
        accessToken: "access-two",
        refreshToken: undefined,
      }),
    ).toBe(id);
    expect(await getConnectionTokens(id)).toEqual({
      accessToken: "access-two",
      refreshToken: "refresh-one",
      tokenExpiresAt: credentials.tokenExpiresAt,
    });
    const [updated] = await db.select().from(schema.integrationConnections);
    expect(updated.syncCursors).toEqual({ C1: "300", C2: "200" });
    expect(updated.lastSyncedAt).toBeInstanceOf(Date);

    await saveConnection({
      ...credentials,
      authType: "api_token",
      refreshToken: null,
    });
    expect((await getConnectionTokens(id))?.refreshToken).toBeNull();
    expect(await getConnectionTokens(randomUUID())).toBeUndefined();
  });

  it("fuses semantic and keyword ranks within one account", async () => {
    const { account, other, useCase } = await fixtures();
    const [both, semantic, keyword] = await db
      .insert(schema.contextChunks)
      .values([
        chunk(
          account.id,
          "Firewall rules: the firewall blocks staging",
          embedding(1, 0.1),
          {
            useCaseId: useCase.id,
          },
        ),
        chunk(account.id, "Network egress is denied", embedding(1, 0)),
        chunk(account.id, "Firewall ticket filed", embedding(0, 1)),
        chunk(other.id, "Firewall firewall", embedding(1, 0)),
      ])
      .returning();
    const search = {
      accountId: account.id,
      query: "firewalls",
      embedding: embedding(1, 0),
    };

    const results = await searchContext(search);
    expect(results.map(({ id }) => id)).toEqual([
      both.id,
      keyword.id,
      semantic.id,
    ]);
    expect(results[0]).not.toHaveProperty("embedding");
    expect(await searchContext({ ...search, limit: 1 })).toHaveLength(1);
    expect(
      (await searchContext({ ...search, useCaseId: useCase.id })).map(
        ({ id }) => id,
      ),
    ).toEqual([both.id]);
    expect(await searchContext({ ...search, query: "" })).toHaveLength(3);

    await db
      .update(schema.accounts)
      .set({ archivedAt: new Date() })
      .where(eq(schema.accounts.id, account.id));
    expect(await searchContext(search)).toEqual([]);
  });

  it("finds a workspace's matches through an HNSW index crowded by another", async () => {
    const { account } = await fixtures();
    const [mine] = await db
      .insert(schema.contextChunks)
      .values(chunk(account.id, "Far but ours", embedding(0.5, 1)))
      .returning();
    const [otherWorkspace] = await db
      .insert(schema.workspaces)
      .values({ name: "Crowded", slug: "crowded" })
      .returning();
    const [{ fdeOwnerId }] = await db
      .select({ fdeOwnerId: schema.accounts.fdeOwnerId })
      .from(schema.accounts)
      .where(eq(schema.accounts.id, account.id));
    const [theirs] = await db
      .insert(schema.accounts)
      .values({
        workspaceId: otherWorkspace.id,
        name: "Acme",
        tier: "Startup",
        fdeOwnerId,
      })
      .returning();
    await db.insert(schema.contextChunks).values(
      Array.from({ length: 300 }, (_, index) => ({
        ...chunk(theirs.id, "Near but theirs", embedding(1, index / 10_000)),
        workspaceId: otherWorkspace.id,
      })),
    );

    const results = await withWorkspaceDb(workspaceId, async (tx) => {
      // Leave the planner only the HNSW index.
      await tx.execute(
        sql`SELECT set_config('enable_seqscan', 'off', true), set_config('enable_bitmapscan', 'off', true), set_config('enable_sort', 'off', true)`,
      );
      return searchContext({
        query: "",
        embedding: embedding(1, 0),
        minSimilarity: 0.1,
      });
    });
    expect(results.map(({ id }) => id)).toContain(mine.id);
    expect(results.map(({ content }) => content)).not.toContain(
      "Near but theirs",
    );
  });

  it("follows use case moves and applies delete policies", async () => {
    const { account, other, useCase } = await fixtures();
    const connectionId = await saveConnection({
      provider: "github",
      externalAccountId: "org",
      authType: "api_token",
      accessToken: "token",
    });
    const [row] = await db
      .insert(schema.contextChunks)
      .values(
        chunk(account.id, "Runbook", embedding(1, 0), {
          useCaseId: useCase.id,
          connectionId,
        }),
      )
      .returning();
    const current = () =>
      db.query.contextChunks.findFirst({
        where: eq(schema.contextChunks.id, row.id),
      });

    await updateUseCase(useCase.id, { accountId: other.id });
    expect((await current())?.accountId).toBe(other.id);

    await db.delete(schema.useCases).where(eq(schema.useCases.id, useCase.id));
    await db
      .delete(schema.integrationConnections)
      .where(eq(schema.integrationConnections.id, connectionId));
    expect(await current()).toMatchObject({
      useCaseId: null,
      connectionId: null,
    });

    await db.delete(schema.accounts).where(eq(schema.accounts.id, other.id));
    expect(await current()).toBeUndefined();
  });
});
