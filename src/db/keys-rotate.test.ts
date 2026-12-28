import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { decryptAiKey } from "@/lib/ai/config";
import { getConnectionTokens, saveConnection } from "@/lib/integration-store";
import { rotateKeys } from "@/lib/keys-rotate";
import { encryptToken, getTokenKeyId } from "@/lib/token-encryption";
import { tryLockTokenRefresh } from "@/lib/token-refresh";
import * as pools from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId, withWorkspaceDb } from "./workspaces";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;

describe.skipIf(!connectionString)("database key rotation", () => {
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
    vi.spyOn(pools, "getDb").mockReturnValue(db);
    vi.spyOn(pools, "getSystemDb").mockReturnValue(db);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("rotates legacy and versioned credentials across workspaces, with dry-run and safe retries", async () => {
    const old = "ab".repeat(32);
    const next = "cd".repeat(32);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", old);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", "");
    vi.stubEnv("INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID", "");
    const first = await getDefaultWorkspaceId();
    const [{ id: second }] = await db
      .insert(schema.workspaces)
      .values({ name: "Other", slug: "other" })
      .returning();
    const legacy = await withWorkspaceDb(first, async (tx) => {
      await tx.insert(schema.aiSettings).values({
        workspaceId: first,
        anthropicKey: encryptToken("legacy-ai", "ai:anthropic"),
      });
      return saveConnection({
        provider: "slack",
        externalAccountId: "team-a",
        authType: "oauth",
        accessToken: "legacy-access",
        refreshToken: "legacy-refresh",
      });
    });
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", `old:${old},next:${next}`);
    const versioned = await withWorkspaceDb(second, async (tx) => {
      await tx.insert(schema.aiSettings).values({
        workspaceId: second,
        openaiKey: encryptToken("versioned-ai", `ai:${second}:openai`),
      });
      return saveConnection({
        provider: "github",
        externalAccountId: "installation-b",
        authType: "oauth",
        accessToken: "",
      });
    });
    const connections = () =>
      db
        .select()
        .from(schema.integrationConnections)
        .orderBy(schema.integrationConnections.provider);
    const before = await connections();
    vi.stubEnv("INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID", "next");
    expect(await rotateKeys({ dryRun: true })).toMatchObject({
      pending: 4,
      rotated: 0,
      conflicts: 0,
    });
    expect(await connections()).toEqual(before);
    await db.transaction(async (tx) => {
      expect(await tryLockTokenRefresh(tx, legacy)).toBe(true);
      expect(await rotateKeys()).toMatchObject({
        pending: 4,
        rotated: 3,
        conflicts: 1,
      });
    });
    expect(await rotateKeys()).toMatchObject({
      pending: 1,
      rotated: 1,
      conflicts: 0,
    });
    expect(await rotateKeys()).toMatchObject({
      pending: 0,
      rotated: 0,
      conflicts: 0,
    });
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", `next:${next}`);
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "");

    const [github, slack] = await connections();
    expect(getTokenKeyId(github.accessTokenEncrypted)).toBe("next");
    expect(github.refreshTokenEncrypted).toBeNull();
    expect(getTokenKeyId(slack.refreshTokenEncrypted!)).toBe("next");
    expect(
      await withWorkspaceDb(first, () => getConnectionTokens(legacy)),
    ).toMatchObject({
      accessToken: "legacy-access",
      refreshToken: "legacy-refresh",
    });
    expect(
      await withWorkspaceDb(second, () => getConnectionTokens(versioned)),
    ).toMatchObject({
      accessToken: "",
      refreshToken: null,
    });
    const { rows } = await db.execute<{
      workspace_id: string;
      anthropic_key: string | null;
      openai_key: string | null;
    }>(sql`SELECT workspace_id, anthropic_key, openai_key FROM ai_settings`);
    expect(
      rows.find((row) => row.workspace_id === first)?.openai_key,
    ).toBeNull();
    expect(
      decryptAiKey(
        rows.find((row) => row.workspace_id === first)?.anthropic_key,
        first,
        "anthropic",
      ),
    ).toBe("legacy-ai");
    expect(
      decryptAiKey(
        rows.find((row) => row.workspace_id === second)?.openai_key,
        second,
        "openai",
      ),
    ).toBe("versioned-ai");
  });
});
