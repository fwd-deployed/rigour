import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { searchContext } from "@/lib/context-search";
import { updateDeployment } from "@/lib/deployment-store";
import {
  getConnectionTokens,
  saveConnection,
  setSyncCursor,
} from "@/lib/integration-store";
import * as databaseModule from "./index";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

function embedding(x: number, y: number) {
  return [x, y, ...Array<number>(schema.embeddingDimensions - 2).fill(0)];
}

describe.skipIf(!connectionString)("integration context storage", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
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
          name,
          tier: "Startup" as const,
          fdeOwnerId: user.id,
        })),
      )
      .returning();
    const [deployment] = await db
      .insert(schema.deployments)
      .values({
        accountId: account.id,
        title: "Rollout",
        stage: "Building",
        fdeOwnerId: user.id,
      })
      .returning();
    return { account, other, deployment };
  }

  function chunk(
    accountId: string,
    content: string,
    vector: number[],
    extra: Partial<schema.NewContextChunk> = {},
  ): schema.NewContextChunk {
    return {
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
    const { account, other, deployment } = await fixtures();
    const [both, semantic, keyword] = await db
      .insert(schema.contextChunks)
      .values([
        chunk(
          account.id,
          "Firewall rules: the firewall blocks staging",
          embedding(1, 0.1),
          {
            deploymentId: deployment.id,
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
      (await searchContext({ ...search, deploymentId: deployment.id })).map(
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

  it("follows deployment moves and applies delete policies", async () => {
    const { account, other, deployment } = await fixtures();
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
          deploymentId: deployment.id,
          connectionId,
        }),
      )
      .returning();
    const current = () =>
      db.query.contextChunks.findFirst({
        where: eq(schema.contextChunks.id, row.id),
      });

    await updateDeployment(deployment.id, { accountId: other.id });
    expect((await current())?.accountId).toBe(other.id);

    await db
      .delete(schema.deployments)
      .where(eq(schema.deployments.id, deployment.id));
    await db
      .delete(schema.integrationConnections)
      .where(eq(schema.integrationConnections.id, connectionId));
    expect(await current()).toMatchObject({
      deploymentId: null,
      connectionId: null,
    });

    await db.delete(schema.accounts).where(eq(schema.accounts.id, other.id));
    expect(await current()).toBeUndefined();
  });
});
