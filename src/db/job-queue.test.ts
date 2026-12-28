import { createHmac, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as retrySync } from "@/app/api/settings/sync/route";
import { saveConnection } from "@/lib/integration-store";
import {
  claimJob,
  enqueueJob,
  finishJob,
  listSyncHealth,
  renewJobLease,
} from "@/lib/job-store";
import { enqueueScheduledJobs, processNextJob } from "@/lib/job-worker";
import { postSlackEvent } from "@/lib/slack-handlers";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { sessionCookie } from "./auth-test-fixture";
import { getDefaultWorkspaceId, withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Durable background jobs", () => {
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
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
  }, 15_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin?.end();
  });

  async function workspace() {
    const [row] = await db
      .insert(schema.workspaces)
      .values({ name: "Test Workspace", slug: randomUUID() })
      .returning({ id: schema.workspaces.id });
    return row.id;
  }

  async function moveTime(id: string, field: "availableAt" | "lockedUntil") {
    await db
      .update(schema.backgroundJobs)
      .set({ [field]: sql`now() - interval '1 second'` })
      .where(eq(schema.backgroundJobs.id, id));
  }

  it("backs off failed attempts, persists the error, and dead-letters exhausted jobs", async () => {
    const id = await workspace();
    const jobId = (await withWorkspaceDb(id, (tx) =>
      enqueueJob(tx, {
        kind: "calendar_sync",
        integrationKey: "calendar_sync",
        maxAttempts: 2,
      }),
    ))!;
    const handler = vi
      .fn()
      .mockRejectedValue(new Error("private upstream response"));
    expect(await processNextJob(id, handler)).toBe(true);
    expect((await listSyncHealth(id))[0]).toMatchObject({
      state: "queued",
      attempts: 1,
      lastError:
        "Calendar sync failed. Check the calendar ID and access token.",
    });
    expect(await processNextJob(id, handler)).toBe(false);
    expect(handler).toHaveBeenCalledOnce();
    await moveTime(jobId, "availableAt");
    expect(await processNextJob(id, handler)).toBe(true);
    expect((await listSyncHealth(id))[0]).toMatchObject({
      state: "dead_letter",
      attempts: 2,
    });
    expect(await claimJob(id)).toBeUndefined();
  });

  it("recovers an expired lease after restart and fences its former owner", async () => {
    const id = await workspace();
    const jobId = (await withWorkspaceDb(id, (tx) =>
      enqueueJob(tx, { kind: "slack_sync", maxAttempts: 2 }),
    ))!;
    const first = (await claimJob(id))!;
    expect(first).toMatchObject({ id: jobId, attempts: 1, state: "running" });
    expect(await claimJob(id)).toBeUndefined();
    await moveTime(jobId, "lockedUntil");
    const recovered = (await claimJob(id))!;
    expect(recovered).toMatchObject({
      id: jobId,
      attempts: 2,
      state: "running",
    });
    expect(await renewJobLease(first)).toBe(false);
    expect(await finishJob(first)).toBe(false);
    expect(await renewJobLease(recovered)).toBe(true);
    await moveTime(jobId, "lockedUntil");
    expect(await claimJob(id)).toBeUndefined();
    const [job] = await db
      .select()
      .from(schema.backgroundJobs)
      .where(eq(schema.backgroundJobs.id, jobId));
    expect(job).toMatchObject({
      state: "dead_letter",
      lastError: "Worker stopped before the attempt finished.",
    });
  });

  it("skips a row locked by another worker and never claims a different workspace's job", async () => {
    const id = await workspace();
    const other = await workspace();
    const first = await withWorkspaceDb(id, (tx) =>
      enqueueJob(tx, { kind: "slack_sync" }),
    );
    const second = await withWorkspaceDb(id, (tx) =>
      enqueueJob(tx, { kind: "slack_sync" }),
    );
    const unrelated = await withWorkspaceDb(other, (tx) =>
      enqueueJob(tx, { kind: "slack_sync" }),
    );
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from background_jobs where id = ${first} for update`,
      );
      expect((await claimJob(id))?.id).toBe(second);
      expect(await claimJob(id)).toBeUndefined();
    });
    expect((await claimJob(id))?.id).toBe(first);
    expect((await claimJob(other))?.id).toBe(unrelated);
  });

  it("queues a signed Slack event once under concurrent redelivery", async () => {
    const id = await getDefaultWorkspaceId(db);
    vi.stubEnv("SLACK_SIGNING_SECRET", "test-signing-secret");
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    await withWorkspaceDb(id, () =>
      saveConnection({
        provider: "slack",
        externalAccountId: "TTEST",
        authType: "oauth",
        accessToken: "test-token",
      }),
    );
    const send = (retry = false) => {
      const body = JSON.stringify({
        type: "event_callback",
        event_id: "Ev1",
        team_id: "TTEST",
        event: retry ? { type: "ignored", retry } : { type: "ignored" },
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", "test-signing-secret")
        .update(`v0:${timestamp}:${body}`)
        .digest("hex");
      return postSlackEvent(
        new NextRequest("http://localhost/api/slack/events", {
          method: "POST",
          body,
          headers: {
            "x-slack-signature": `v0=${signature}`,
            "x-slack-request-timestamp": timestamp,
          },
        }),
      );
    };
    expect(
      (await Promise.all([send(), send(true)])).map(
        (response) => response.status,
      ),
    ).toEqual([200, 200]);
    expect(
      await withWorkspaceDb(id, (tx) =>
        tx.select().from(schema.webhookDeliveries),
      ),
    ).toHaveLength(1);
    expect(
      await withWorkspaceDb(id, (tx) =>
        tx.select().from(schema.backgroundJobs),
      ),
    ).toHaveLength(1);
    expect(await processNextJob(id)).toBe(true);
    expect(await processNextJob(id)).toBe(false);
  });

  it("gives only editors a fresh attempt after a failed sync", async () => {
    const id = await getDefaultWorkspaceId(db);
    const [user] = await db
      .insert(schema.users)
      .values({
        email: "jobs@example.test",
        name: "Jobs",
        passwordHash: "test",
      })
      .returning();
    await withWorkspaceDb(id, (tx) =>
      enqueueJob(tx, {
        kind: "calendar_sync",
        integrationKey: "calendar_sync",
        activeKey: "calendar_sync",
        maxAttempts: 1,
      }),
    );
    const original = (await claimJob(id))!;
    expect(await finishJob(original, "Calendar failed.")).toBe(true);
    const request = (cookie: string) =>
      new NextRequest("http://localhost/api/settings/sync?key=calendar_sync", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
      });
    expect(
      (await retrySync(request(await sessionCookie(db, user.id, "viewer"))))
        .status,
    ).toBe(403);
    expect(
      (await retrySync(request(await sessionCookie(db, user.id, "member"))))
        .status,
    ).toBe(202);
    expect((await listSyncHealth(id, "calendar_sync"))[0]).toMatchObject({
      state: "queued",
      attempts: 0,
    });
  });

  it("processes a due brief while a bulk job is still running", async () => {
    const id = await workspace();
    await withWorkspaceDb(id, async (tx) => {
      await enqueueJob(tx, { kind: "context_index" });
      await enqueueJob(tx, { kind: "pre_call_briefs" });
    });
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const bulk = processNextJob(
      id,
      async (job) => {
        started.resolve();
        expect(job.kind).toBe("context_index");
        await resume.promise;
      },
      "general",
    );
    try {
      await started.promise;
      const deliver = vi.fn(async () => {});
      expect(await processNextJob(id, deliver, "pre_call")).toBe(true);
      expect(deliver).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "pre_call_briefs" }),
      );
      expect(await processNextJob(id, deliver, "pre_call")).toBe(false);
    } finally {
      resume.resolve();
      await bulk;
    }
  });

  it("enqueues a recurring job no more than once per schedule slot", async () => {
    const id = await workspace();
    vi.stubEnv("CONTEXT_INDEX_INTERVAL_MINUTES", "10");
    vi.stubEnv("PATTERN_CLUSTER_INTERVAL_MINUTES", "");
    vi.stubEnv("BRIEF_SCHEDULE_ENABLED", "false");
    const now = Date.now();
    await Promise.all([
      enqueueScheduledJobs(id, now),
      enqueueScheduledJobs(id, now),
    ]);
    expect(await processNextJob(id, async () => {})).toBe(true);
    await enqueueScheduledJobs(id, now);
    expect(await claimJob(id)).toBeUndefined();
    await enqueueScheduledJobs(id, now + 10 * 60_000);
    expect((await claimJob(id))?.kind).toBe("context_index");
  });

  it("keeps long recurring intervals within the existing schedule limit", async () => {
    const id = await workspace();
    vi.stubEnv("CONTEXT_INDEX_INTERVAL_MINUTES", String(30 * 24 * 60));
    vi.stubEnv("PATTERN_CLUSTER_INTERVAL_MINUTES", "");
    vi.stubEnv("BRIEF_SCHEDULE_ENABLED", "false");
    const interval = 2 ** 31 - 1;
    await enqueueScheduledJobs(id, interval - 1);
    expect(await processNextJob(id, async () => {})).toBe(true);
    await enqueueScheduledJobs(id, interval);
    expect((await claimJob(id))?.kind).toBe("context_index");
  });
});
