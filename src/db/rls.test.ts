import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAccount, getAccount } from "@/lib/account-store";
import type { AccountFields } from "@/lib/accounts";
import * as pools from "./index";
import * as schema from "./schema";
import {
  getCurrentWorkspaceId,
  getDefaultWorkspaceId,
  withActiveWorkspaceDb,
  withWorkspaceDb,
} from "./workspaces";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const records = [
  ["accounts", "name"],
  ["deployments", "name"],
  ["use_cases", "title"],
  ["contacts", "name"],
  ["asks", "title"],
  ["activities", "summary"],
  ["call_closeouts", "title"],
  ["closeout_items", "status"],
  ["ai_settings", "llm_model"],
] as const;

describe.skipIf(!connectionString)("workspace row-level security", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let system: Pool;
  let runtime: Pool;
  let runtimeDb: ReturnType<typeof drizzle<typeof schema>>;
  let wsA: string;
  let wsB: string;
  let userId: string;
  let accountA: string;
  let accountB: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    system = new Pool({ connectionString: url.href });
    runtime = new Pool({ connectionString: url.href, max: 1 });
    const systemDb = drizzle(system, { schema });
    runtimeDb = drizzle(runtime, { schema });
    vi.spyOn(pools, "getSystemDb").mockReturnValue(systemDb);
    vi.spyOn(pools, "getDb").mockReturnValue(runtimeDb);
    await migrate(systemDb, { migrationsFolder: "drizzle" });
    wsA = await getDefaultWorkspaceId();
    [{ id: wsB }] = await systemDb
      .insert(schema.workspaces)
      .values({ name: "Other workspace", slug: "other" })
      .returning();
    [{ id: userId }] = await systemDb
      .insert(schema.users)
      .values({ name: "Owner", email: "owner@example.test", passwordHash: "!" })
      .returning();

    async function fixture(workspaceId: string) {
      return withWorkspaceDb(workspaceId, async (db) => {
        const [account] = await db
          .insert(schema.accounts)
          .values({
            workspaceId,
            name: "Acme",
            tier: "Startup",
            fdeOwnerId: userId,
          })
          .returning();
        const scope = { workspaceId, accountId: account.id };
        const [deployment] = await db
          .insert(schema.deployments)
          .values({
            ...scope,
            name: "Topology",
            deploymentType: "Dedicated SaaS",
            cloudProvider: "AWS",
            environment: "Staging",
            status: "Provisioning",
          })
          .returning();
        const [useCase] = await db
          .insert(schema.useCases)
          .values({
            ...scope,
            title: "Pilot",
            stage: "Live",
            fdeOwnerId: userId,
            deploymentId: deployment.id,
          })
          .returning();
        await db.insert(schema.contacts).values({
          ...scope,
          name: "Customer",
          persona: "Champion",
        });
        const [ask] = await db
          .insert(schema.asks)
          .values({
            ...scope,
            title: "Export",
            kind: "Product Feedback",
            waitingOn: "Core Product",
            status: "Open",
            priority: "P2",
            useCaseId: useCase.id,
          })
          .returning();
        await db.insert(schema.activities).values({
          ...scope,
          kind: "Milestone",
          summary: "Shipped",
          authorId: userId,
          occurredAt: new Date(),
          askId: ask.id,
          useCaseId: useCase.id,
        });
        const [closeout] = await db
          .insert(schema.callCloseouts)
          .values({
            ...scope,
            key: randomUUID(),
            title: "Debrief",
            createdBy: userId,
          })
          .returning();
        await db.insert(schema.closeoutItems).values({
          workspaceId,
          closeoutId: closeout.id,
          position: 0,
          type: "call",
          body: {},
        });
        await db
          .insert(schema.aiSettings)
          .values({ workspaceId, llmModel: "mock" });
        return account.id;
      });
    }
    accountA = await fixture(wsA);
    accountB = await fixture(wsB);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await runtime?.end();
    await system?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("enables and forces RLS on all tenant relations", async () => {
    const { rows } = await system.query<{ relname: string }>(
      "SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity AND relnamespace = 'public'::regnamespace ORDER BY relname",
    );
    expect(rows.map(({ relname }) => relname)).toEqual([
      "accounts",
      "activities",
      "ai_settings",
      "api_tokens",
      "asks",
      "audit_logs",
      "background_jobs",
      "calendar_events",
      "call_closeouts",
      "closeout_items",
      "contacts",
      "context_chunks",
      "context_sources",
      "deployments",
      "integration_connections",
      "pattern_runs",
      "slack_captures",
      "slack_channels",
      "slack_deliveries",
      "sync_runs",
      "use_cases",
      "webhook_deliveries",
    ]);
  });

  it("sees no tenant rows without a workspace and rejects inserts", async () => {
    await runtimeDb.transaction(async (db) => {
      await db.execute(sql`SET LOCAL ROLE rigour_app`);
      for (const [name] of records) {
        const table = sql.identifier(name);
        expect((await db.execute(sql`SELECT * FROM ${table}`)).rows).toEqual(
          [],
        );
      }
      await expect(
        db.insert(schema.accounts).values({
          workspaceId: wsA,
          name: "Unscoped",
          tier: "Startup",
          fdeOwnerId: userId,
        }),
      ).rejects.toMatchObject({ cause: { code: "42501" } });
    });
  });

  it.each(records)(
    "isolates selects, inserts, updates and deletes on %s",
    async (name, column) => {
      const table = sql.identifier(name);
      const field = sql.identifier(column);
      await withWorkspaceDb(wsA, async (db) => {
        const rows = await db.execute(sql`SELECT workspace_id FROM ${table}`);
        expect(rows.rows).toEqual([{ workspace_id: wsA }]);
        expect(
          (
            await db.execute(
              sql`UPDATE ${table} SET ${field} = ${field} WHERE workspace_id = ${wsB}`,
            )
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await db.execute(
              sql`DELETE FROM ${table} WHERE workspace_id = ${wsB}`,
            )
          ).rowCount,
        ).toBe(0);
        await expect(
          db.transaction((tx) =>
            tx.execute(
              sql`UPDATE ${table} SET workspace_id = ${wsB} WHERE workspace_id = ${wsA}`,
            ),
          ),
        ).rejects.toMatchObject({ cause: { code: "42501" } });
        await expect(
          db.transaction((tx) =>
            tx.execute(sql`INSERT INTO ${table} SELECT
          (jsonb_populate_record(NULL::${table}, to_jsonb(row) || jsonb_build_object('workspace_id', ${wsB}::uuid, 'id', gen_random_uuid()))).*
          FROM ${table} AS row`),
          ),
        ).rejects.toMatchObject({ cause: { code: "42501" } });
      });
      await withWorkspaceDb(wsB, async (db) => {
        expect(
          (await db.execute(sql`SELECT workspace_id FROM ${table}`)).rows,
        ).toEqual([{ workspace_id: wsB }]);
      });
    },
  );

  it("reuses one connection without carrying workspace state after success or rollback", async () => {
    const inspect = (
      workspaceId: string,
      visibleId: string,
      hiddenId: string,
    ) =>
      withWorkspaceDb(workspaceId, async (db) => {
        const session = await db.execute(
          sql`SELECT pg_backend_pid() AS pid, current_user AS role`,
        );
        expect(session.rows[0].role).toBe("rigour_app");
        expect(getCurrentWorkspaceId()).toBe(workspaceId);
        await withWorkspaceDb(workspaceId, async (nested) =>
          expect(nested).toBe(db),
        );
        expect((await getAccount(visibleId))?.id).toBe(visibleId);
        expect(await getAccount(hiddenId)).toBeUndefined();
        return session.rows[0].pid;
      });
    const pids = await Promise.all([
      inspect(wsA, accountA, accountB),
      inspect(wsB, accountB, accountA),
      inspect(wsA, accountA, accountB),
    ]);
    expect(new Set(pids).size).toBe(1);
    await expect(
      withWorkspaceDb(wsA, () => withWorkspaceDb(wsB, async () => {})),
    ).rejects.toThrow("Cannot switch workspace");
    const { rows } = await runtime.query(
      "SELECT pg_backend_pid() AS pid, NULLIF(current_setting('app.workspace_id', true), '') AS workspace_id",
    );
    expect(rows).toEqual([{ pid: pids[0], workspace_id: null }]);
    expect(getCurrentWorkspaceId()).toBeUndefined();
  });

  it("uses the default workspace in self-hosted mode and fails closed in hosted mode", async () => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", undefined);
    const fields: AccountFields = {
      name: "New account",
      tier: "Startup",
      fdeOwnerId: userId,
      domain: null,
      industry: null,
      health: "Green",
      arr: null,
      partnerOwner: null,
      slackChannelUrl: null,
      docsUrl: null,
      environmentNotes: null,
    };
    const created = await createAccount(fields);
    expect(created?.workspaceId).toBe(wsA);
    expect(await getAccount(accountB)).toBeUndefined();
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    await expect(getAccount(accountA)).rejects.toThrow(
      "context is required in hosted mode",
    );
    await withWorkspaceDb(wsB, async () => {
      expect((await createAccount(fields))?.workspaceId).toBe(wsB);
      expect(
        await withActiveWorkspaceDb(async () => getCurrentWorkspaceId()),
      ).toBe(wsB);
    });
  });
});
