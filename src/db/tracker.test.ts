import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { postTrackerWebhook } from "@/lib/tracker-handlers";
import {
  githubMerged,
  githubRequest,
  linearDone,
  linearRequest,
} from "../../mock-trackers/fixtures";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

const connectionString = process.env.DATABASE_URL;
const secret = "test-secret";

describe.skipIf(!connectionString)("Tracker webhooks", () => {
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
    vi.stubEnv("LINEAR_WEBHOOK_SECRET", secret);
    vi.stubEnv("GITHUB_WEBHOOK_SECRET", secret);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE "${database}" WITH (FORCE)`);
    await admin?.end();
  });

  function deliver(
    provider: "linear" | "github",
    {
      path,
      body,
      headers,
    }: { path: string; body: string; headers: Record<string, string> },
  ) {
    return postTrackerWebhook(
      new NextRequest(`http://localhost${path}`, {
        method: "POST",
        headers,
        body,
      }),
      provider,
    );
  }

  it("completes linked asks once and logs milestones", async () => {
    const [owner, actor] = await db
      .insert(schema.users)
      .values(
        ["owner@example.com", "Linear.User@example.com"].map((email) => ({
          email,
          name: email,
          passwordHash: "x",
        })),
      )
      .returning();
    const [active, archived] = await db
      .insert(schema.accounts)
      .values(
        [null, new Date()].map((archivedAt) => ({
          workspaceId,
          name: "Acme",
          tier: "Enterprise" as const,
          fdeOwnerId: owner.id,
          archivedAt,
        })),
      )
      .returning();
    const issue = "https://linear.app/acme/issue/ENG-1";
    const pull = "https://github.com/acme/app_x/pull/1";
    const add = async (externalUrl: string, accountId = active.id) => {
      const [ask] = await db
        .insert(schema.asks)
        .values({
          workspaceId,
          accountId,
          externalUrl,
          title: externalUrl,
          kind: "Blocker",
          waitingOn: "Core Product",
          status: "Blocked",
          priority: "P1",
        })
        .returning();
      return ask.id;
    };
    const fromLinear = await add(`${issue}/renamed-slug`);
    const fromGitHub = await add(`${pull}/files`);
    const untouched = [
      await add(`${issue}0`),
      await add("https://github.com/acme/appyx/pull/1"),
      await add(issue, archived.id),
    ];

    const delivery = linearRequest(linearDone(issue), secret);
    const linear = () => deliver("linear", delivery);
    expect(await (await linear()).json()).toEqual({ completed: 1 });
    // Redelivery must not touch a newly linked ask.
    const linkedAfterDelivery = await add(issue);
    expect(await (await linear()).json()).toEqual({ completed: 0 });
    const merged = await deliver(
      "github",
      githubRequest(githubMerged(pull), secret),
    );
    expect(await merged.json()).toEqual({ completed: 1 });

    const asks = await db.select().from(schema.asks);
    const status = (id: string) => asks.find((ask) => ask.id === id)?.status;
    expect([fromLinear, fromGitHub].map(status)).toEqual(["Done", "Done"]);
    expect(untouched.map(status)).toEqual(["Blocked", "Blocked", "Blocked"]);
    expect(status(linkedAfterDelivery)).toBe("Blocked");
    expect(await db.select().from(schema.webhookDeliveries)).toHaveLength(2);
    const milestones = await db.select().from(schema.activities);
    expect(milestones).toHaveLength(2);
    expect(milestones.find((row) => row.askId === fromLinear)).toMatchObject({
      kind: "Milestone",
      authorId: actor.id,
    });
    expect(milestones.find((row) => row.askId === fromGitHub)).toMatchObject({
      kind: "Milestone",
      authorId: owner.id,
    });
    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.id, active.id));
    expect(account.lastActivityAt).not.toBeNull();
  });

  it("rejects bad signatures, oversized bodies, and unset secrets", async () => {
    const payload = githubMerged("https://github.com/acme/app/pull/2");
    const bad = await deliver("github", githubRequest(payload, "wrong"));
    expect(bad.status).toBe(401);
    const large = githubRequest({ ...payload, x: "x".repeat(2 ** 20) }, secret);
    expect((await deliver("github", large)).status).toBe(413);
    vi.stubEnv("GITHUB_WEBHOOK_SECRET", "");
    try {
      const unset = await deliver("github", githubRequest(payload, secret));
      expect(unset.status).toBe(503);
    } finally {
      vi.stubEnv("GITHUB_WEBHOOK_SECRET", secret);
    }
  });

  it("routes a hosted GitHub completion only to workspaces with matching asks", async () => {
    const other = await db
      .insert(schema.workspaces)
      .values([
        { name: "Second", slug: "second" },
        { name: "Third", slug: "third" },
      ])
      .returning({ id: schema.workspaces.id });
    const scopes = [workspaceId, ...other.map(({ id }) => id)];
    const issue = "https://github.com/acme/hosted/pull/1";
    const [owner] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .limit(1);
    const accounts = await db
      .insert(schema.accounts)
      .values(
        scopes.map((workspaceId) => ({
          workspaceId,
          name: "Hosted account",
          tier: "Enterprise" as const,
          fdeOwnerId: owner.id,
        })),
      )
      .returning();
    const records = await db
      .insert(schema.asks)
      .values(
        accounts.map(({ id: accountId, workspaceId }, index) => ({
          workspaceId,
          accountId,
          title: "Hosted ask",
          externalUrl: index < 2 ? issue : `${issue}0`,
          kind: "Blocker" as const,
          waitingOn: "Core Product" as const,
          status: "Blocked" as const,
          priority: "P1" as const,
        })),
      )
      .returning();

    const previousMode = process.env.RIGOUR_DEPLOYMENT_MODE;
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    const complete = () =>
      deliver("github", githubRequest(githubMerged(issue), secret));
    try {
      const response = await complete();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ completed: 2 });
      expect(await (await complete()).json()).toEqual({ completed: 0 });
      const updated = await db.select().from(schema.asks);
      expect(
        records.map(({ id }) => updated.find((ask) => ask.id === id)?.status),
      ).toEqual(["Done", "Done", "Blocked"]);
      const milestones = await db.select().from(schema.activities);
      expect(
        records.map(
          ({ id }) =>
            milestones.find((activity) => activity.askId === id)?.workspaceId,
        ),
      ).toEqual([scopes[0], scopes[1], undefined]);
    } finally {
      vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", previousMode);
    }
  });
});
