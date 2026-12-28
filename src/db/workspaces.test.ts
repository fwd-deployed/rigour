import { randomUUID } from "node:crypto";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { getDefaultWorkspaceId } from "./workspaces";

const connectionString = process.env.DATABASE_URL;
const migrationsFolder = "drizzle";

async function withDatabase(run: (pool: Pool) => Promise<void>) {
  const admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
  const name = `rigour_workspace_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${name}`;
    pool = new Pool({ connectionString: url.href });
    await run(pool);
  } finally {
    try {
      if (pool) {
        await pool.end();
        await admin.query(`DROP DATABASE "${name}"`);
      }
    } finally {
      await admin.end();
    }
  }
}

const owner = randomUUID();
const member = randomUUID();
const closeoutKey = randomUUID();

function tenantFixtures(external: string) {
  const account = randomUUID();
  const deployment = randomUUID();
  const useCase = randomUUID();
  const ask = randomUUID();
  const activity = randomUUID();
  const connection = randomUUID();
  const closeout = randomUUID();
  const rows = {
    accounts: {
      id: account,
      name: "Acme",
      domain: "acme.example",
      tier: "Startup",
      fde_owner_id: owner,
    },
    deployments: {
      id: deployment,
      account_id: account,
      name: "Prod",
      deployment_type: "SaaS",
      environment: "Production",
      status: "Active",
      cloud_provider: "AWS",
    },
    use_cases: {
      id: useCase,
      account_id: account,
      deployment_id: deployment,
      title: "Rollout",
      stage: "Building",
      fde_owner_id: owner,
    },
    contacts: { account_id: account, name: "Contact", persona: "Champion" },
    asks: {
      id: ask,
      account_id: account,
      use_case_id: useCase,
      title: "Ask",
      kind: "Blocker",
      waiting_on: "FDE",
      status: "Open",
      priority: "P1",
    },
    pattern_runs: { method: "fixture", themes: "[]" },
    activities: {
      id: activity,
      account_id: account,
      use_case_id: useCase,
      ask_id: ask,
      kind: "Call",
      summary: "Call",
      author_id: owner,
      occurred_at: new Date(),
    },
    slack_deliveries: { key: "delivery" },
    calendar_events: {
      account_id: account,
      use_case_id: useCase,
      external_id: "external-event",
      title: "Event",
      starts_at: new Date(),
      ends_at: new Date(),
      attendee_emails: [],
    },
    context_sources: {
      account_id: account,
      url: `https://acme.example/${external}`,
    },
    integration_connections: {
      id: connection,
      provider: "slack",
      external_account_id: external,
      auth_type: "api_token",
      access_token_encrypted: "fixture",
    },
    context_chunks: {
      account_id: account,
      use_case_id: useCase,
      connection_id: connection,
      source: "slack",
      source_id: external,
      content: "Context",
    },
    call_closeouts: {
      id: closeout,
      key: closeoutKey,
      account_id: account,
      title: "Closeout",
      created_by: owner,
    },
    closeout_items: {
      closeout_id: closeout,
      position: 0,
      type: "call",
      body: "{}",
    },
    ai_settings: { llm_model: "saved-model" },
    slack_channels: {
      connection_id: connection,
      account_id: account,
      channel_id: `C-${external}`,
      name: "Slack",
    },
    slack_captures: {
      connection_id: connection,
      channel_id: `C-${external}`,
      message_ts: "1",
      kind: "ask",
      ask_id: ask,
      activity_id: activity,
    },
    api_tokens: { user_id: owner, name: "Agent", token_hash: external },
  };
  return {
    rows,
    account,
    deployment,
    useCase,
    ask,
    activity,
    connection,
    closeout,
  };
}

async function insert(pool: Pool, table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await pool.query(
    `INSERT INTO "${table}" (${columns.map((name) => `"${name}"`).join(", ")})
     VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")})`,
    Object.values(row),
  );
}

it.skipIf(!connectionString)(
  "migrates a clean database into an empty default workspace",
  async () => {
    await withDatabase(async (pool) => {
      await migrate(drizzle(pool), { migrationsFolder });
      expect(
        (await pool.query("SELECT name, slug FROM workspaces")).rows,
      ).toEqual([{ name: "Default", slug: "default" }]);
      expect(
        (await pool.query("SELECT * FROM workspace_members")).rows,
      ).toEqual([]);
      expect((await pool.query("SELECT * FROM ai_settings")).rows).toEqual([]);
    });
  },
  15000,
);

async function applyWorkspaceUpgrade(pool: Pool, seed: () => Promise<void>) {
  const migrations = readMigrationFiles({ migrationsFolder });
  for (const migration of migrations.slice(0, 15)) {
    for (const statement of migration.sql) await pool.query(statement);
  }
  await seed();
  for (const statement of migrations[15].sql) await pool.query(statement);
}

it.skipIf(!connectionString)(
  "keeps existing tokens' access and makes new ones read-only by default",
  async () => {
    await withDatabase(async (pool) => {
      const addToken = (hash: string) =>
        pool.query(
          `INSERT INTO api_tokens (workspace_id, user_id, name, token_hash)
           SELECT w.id, u.id, 'Agent', $1 FROM workspaces w, users u
           RETURNING *`,
          [hash],
        );
      const migrations = readMigrationFiles({ migrationsFolder });
      for (const migration of migrations.slice(0, 17)) {
        for (const statement of migration.sql) await pool.query(statement);
      }
      await pool.query(
        "INSERT INTO users (email, name, password_hash) VALUES ('a@example.com', 'A', '!')",
      );
      await addToken("before");
      for (const statement of migrations[17].sql) await pool.query(statement);
      expect(
        (await pool.query("SELECT scopes, expires_at FROM api_tokens")).rows,
      ).toEqual([{ scopes: ["read", "write"], expires_at: null }]);
      expect((await addToken("after")).rows).toMatchObject([
        { scopes: ["read"], expires_at: null },
      ]);
      await expect(
        pool.query("UPDATE api_tokens SET scopes = '{admin}'"),
      ).rejects.toMatchObject({ code: "23514" });
    });
  },
  15000,
);

it.skipIf(!connectionString)(
  "backfills the earliest sign-in user as owner ahead of disabled demo users",
  async () => {
    await withDatabase(async (pool) => {
      await applyWorkspaceUpgrade(pool, async () => {
        await pool.query(
          `INSERT INTO users (email, name, password_hash, created_at) VALUES
            ('demo@example.com', 'Demo', '!', '2025-01-01'),
            ('operator@example.com', 'Operator', 'fixture-hash', '2025-02-01'),
            ('teammate@example.com', 'Teammate', 'fixture-hash', '2025-03-01')`,
        );
      });
      expect(
        (
          await pool.query(
            `SELECT u.email, m.role FROM workspace_members m
             JOIN users u ON u.id = m.user_id ORDER BY u.created_at`,
          )
        ).rows,
      ).toEqual([
        { email: "demo@example.com", role: "member" },
        { email: "operator@example.com", role: "owner" },
        { email: "teammate@example.com", role: "member" },
      ]);
    });
  },
  15000,
);

it.skipIf(!connectionString)(
  "backfills legacy rows and enforces workspace boundaries",
  async () => {
    await withDatabase(async (pool) => {
      const legacy = tenantFixtures("legacy");
      await applyWorkspaceUpgrade(pool, async () => {
        await pool.query(
          `INSERT INTO users (id, email, name, password_hash, created_at) VALUES
          ($1, 'member@example.com', 'Member', '!', '2025-02-01'),
          ($2, 'owner@example.com', 'Owner', '!', '2025-01-01')`,
          [member, owner],
        );
        for (const [table, row] of Object.entries(legacy.rows)) {
          await insert(
            pool,
            table,
            table === "ai_settings" ? { ...row, id: 1 } : row,
          );
        }
      });

      const workspaceId = await getDefaultWorkspaceId(drizzle(pool));
      for (const table of Object.keys(legacy.rows)) {
        expect(
          (await pool.query(`SELECT workspace_id FROM "${table}"`)).rows,
          table,
        ).toEqual([{ workspace_id: workspaceId }]);
      }
      expect(
        (
          await pool.query(
            "SELECT workspace_id, user_id, role FROM workspace_members ORDER BY role",
          )
        ).rows,
      ).toEqual([
        { workspace_id: workspaceId, user_id: owner, role: "owner" },
        { workspace_id: workspaceId, user_id: member, role: "member" },
      ]);
      expect(
        (await pool.query("SELECT llm_model FROM ai_settings")).rows,
      ).toEqual([{ llm_model: "saved-model" }]);

      const [{ id: otherId }] = (
        await pool.query(
          "INSERT INTO workspaces (name, slug) VALUES ('Other', 'other') RETURNING id",
        )
      ).rows;
      const other = tenantFixtures("other");
      for (const [table, row] of Object.entries(other.rows)) {
        await insert(pool, table, { ...row, workspace_id: otherId });
      }

      await expect(
        insert(pool, "integration_connections", {
          ...legacy.rows.integration_connections,
          id: randomUUID(),
          workspace_id: otherId,
        }),
      ).rejects.toMatchObject({
        code: "23505",
        constraint: "integration_connections_provider_external_unique",
      });

      const calendar = {
        ...legacy.rows.calendar_events,
        workspace_id: workspaceId,
      };
      await expect(
        insert(pool, "calendar_events", calendar),
      ).rejects.toMatchObject({ code: "23505" });

      for (const [column, target, tables] of [
        [
          "account_id",
          other.account,
          [
            "deployments",
            "use_cases",
            "contacts",
            "asks",
            "activities",
            "calendar_events",
            "context_sources",
            "context_chunks",
            "call_closeouts",
            "slack_channels",
          ],
        ],
        ["deployment_id", other.deployment, ["use_cases"]],
        [
          "use_case_id",
          other.useCase,
          ["asks", "activities", "calendar_events", "context_chunks"],
        ],
        ["ask_id", other.ask, ["activities", "slack_captures"]],
        ["activity_id", other.activity, ["slack_captures"]],
        [
          "connection_id",
          other.connection,
          [
            "calendar_events",
            "context_chunks",
            "slack_channels",
            "slack_captures",
          ],
        ],
        ["closeout_id", other.closeout, ["closeout_items"]],
      ] as const) {
        for (const table of tables) {
          await expect(
            pool.query(
              `UPDATE "${table}" SET "${column}" = $1 WHERE workspace_id = $2`,
              [target, workspaceId],
            ),
            `${table}.${column}`,
          ).rejects.toMatchObject({
            code: "23503",
            constraint: `${table}_workspace_${column}_fk`,
          });
        }
      }

      await insert(pool, "calendar_events", {
        ...calendar,
        connection_id: legacy.connection,
      });

      for (const [table, id, links] of [
        ["deployments", legacy.deployment, [["use_cases", "deployment_id"]]],
        [
          "use_cases",
          legacy.useCase,
          [
            ["asks", "use_case_id"],
            ["activities", "use_case_id"],
            ["calendar_events", "use_case_id"],
            ["context_chunks", "use_case_id"],
          ],
        ],
        ["asks", legacy.ask, [["activities", "ask_id"]]],
        [
          "integration_connections",
          legacy.connection,
          [["context_chunks", "connection_id"]],
        ],
      ] as const) {
        await pool.query(`DELETE FROM "${table}" WHERE id = $1`, [id]);
        for (const [child, column] of links) {
          const { rows } = await pool.query(
            `SELECT workspace_id, "${column}" FROM "${child}" WHERE workspace_id = $1`,
            [workspaceId],
          );
          expect(rows, `${child}.${column}`).not.toHaveLength(0);
          for (const row of rows)
            expect(row).toEqual({ workspace_id: workspaceId, [column]: null });
        }
      }
    });
  },
  15000,
);
