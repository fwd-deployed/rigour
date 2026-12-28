import { and, asc, desc, eq, gt, inArray, lte, ne, or, sql } from "drizzle-orm";
import { backgroundJobs, syncRuns, webhookDeliveries } from "@/db/schema";
import {
  resolveWorkspaceId,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";

export type Job = typeof backgroundJobs.$inferSelect;
export type JobKind = Job["kind"];
export type JobLane = "pre_call" | "general";

type JobInput = {
  kind: JobKind;
  payload?: Job["payload"];
  integrationKey?: string;
  activeKey?: string;
  scheduleKey?: string;
  maxAttempts?: number;
};

export async function lockCalendarQueue(db: WorkspaceDb) {
  const key = `calendar-queue:${resolveWorkspaceId()}`;
  await db.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
}

function pendingCalendarSync() {
  return and(
    eq(backgroundJobs.workspaceId, resolveWorkspaceId()),
    eq(backgroundJobs.kind, "calendar_sync"),
    inArray(backgroundJobs.state, ["queued", "running"]),
  );
}

export async function hasPendingCalendarSync(db: WorkspaceDb) {
  const [job] = await db
    .select({ id: backgroundJobs.id })
    .from(backgroundJobs)
    .where(pendingCalendarSync())
    .limit(1);
  return Boolean(job);
}

export async function stopCalendarSyncs(db: WorkspaceDb) {
  await db
    .update(backgroundJobs)
    .set({
      state: "dead_letter",
      lockedUntil: null,
      lastError: "Calendar connection changed. Sync again to refresh events.",
      finishedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(pendingCalendarSync());
}

export async function enqueueJob(
  db: WorkspaceDb,
  { integrationKey, payload = {}, ...input }: JobInput,
) {
  if (input.kind === "calendar_sync") await lockCalendarQueue(db);
  const workspaceId = resolveWorkspaceId();
  const [job] = await db
    .insert(backgroundJobs)
    .values({ workspaceId, payload, ...input })
    .onConflictDoNothing()
    .returning({ id: backgroundJobs.id });
  if (job && integrationKey)
    await db
      .insert(syncRuns)
      .values({ workspaceId, jobId: job.id, integrationKey });
  return job?.id;
}

export async function recordWebhookDelivery(
  db: WorkspaceDb,
  provider: "slack" | "linear" | "github",
  deliveryId: string,
) {
  const [delivery] = await db
    .insert(webhookDeliveries)
    .values({ workspaceId: resolveWorkspaceId(), provider, deliveryId })
    .onConflictDoNothing()
    .returning({ deliveryId: webhookDeliveries.deliveryId });
  return Boolean(delivery);
}

const leaseSeconds = 120;
const leaseExpiry = sql`now() + ${leaseSeconds} * interval '1 second'`;
const leaseExpired = "Worker stopped before the attempt finished.";

export function claimJob(workspaceId: string, lane?: JobLane) {
  return withWorkspaceDb(workspaceId, async (db) => {
    const scoped = eq(backgroundJobs.workspaceId, workspaceId);
    const inLane =
      lane === "pre_call"
        ? eq(backgroundJobs.kind, "pre_call_briefs")
        : lane === "general"
          ? ne(backgroundJobs.kind, "pre_call_briefs")
          : undefined;
    const expired = and(
      eq(backgroundJobs.state, "running"),
      lte(backgroundJobs.lockedUntil, sql`now()`),
    );
    // A crash on the last attempt must not leave a permanently running job.
    await db
      .update(backgroundJobs)
      .set({
        state: "dead_letter",
        lastError: leaseExpired,
        lockedUntil: null,
        finishedAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(
        inArray(
          backgroundJobs.id,
          db
            .select({ id: backgroundJobs.id })
            .from(backgroundJobs)
            .where(
              and(
                scoped,
                inLane,
                expired,
                eq(backgroundJobs.attempts, backgroundJobs.maxAttempts),
              ),
            )
            .for("update", { skipLocked: true }),
        ),
      );

    const [candidate] = await db
      .select({ id: backgroundJobs.id, state: backgroundJobs.state })
      .from(backgroundJobs)
      .where(
        and(
          scoped,
          inLane,
          sql`${backgroundJobs.attempts} < ${backgroundJobs.maxAttempts}`,
          or(
            expired,
            and(
              eq(backgroundJobs.state, "queued"),
              lte(backgroundJobs.availableAt, sql`now()`),
            ),
          ),
        ),
      )
      .orderBy(asc(backgroundJobs.availableAt), asc(backgroundJobs.id))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return;
    const [job] = await db
      .update(backgroundJobs)
      .set({
        state: "running",
        attempts: sql`${backgroundJobs.attempts} + 1`,
        lockedUntil: leaseExpiry,
        lastError: candidate.state === "running" ? leaseExpired : undefined,
        updatedAt: sql`now()`,
      })
      .where(eq(backgroundJobs.id, candidate.id))
      .returning();
    return job;
  });
}

function heldLease(job: Job) {
  return and(
    eq(backgroundJobs.id, job.id),
    eq(backgroundJobs.state, "running"),
    eq(backgroundJobs.attempts, job.attempts),
    gt(backgroundJobs.lockedUntil, sql`now()`),
  );
}

export function renewJobLease(job: Job) {
  return withWorkspaceDb(job.workspaceId, async (db) => {
    const result = await db
      .update(backgroundJobs)
      .set({ lockedUntil: leaseExpiry, updatedAt: sql`now()` })
      .where(heldLease(job));
    return result.rowCount === 1;
  });
}

export function finishJob(job: Job, error?: string, summary?: string) {
  return withWorkspaceDb(job.workspaceId, async (db) => {
    const retry = error !== undefined && job.attempts < job.maxAttempts;
    const seconds = Math.min(30 * 2 ** (job.attempts - 1), 3600);
    const result = await db
      .update(backgroundJobs)
      .set({
        state: retry
          ? "queued"
          : error === undefined
            ? "succeeded"
            : "dead_letter",
        availableAt: retry
          ? sql`now() + ${seconds} * interval '1 second'`
          : undefined,
        lockedUntil: null,
        // Successful jobs no longer need their input (which may contain Slack content).
        payload: error === undefined ? {} : undefined,
        lastError: error ?? null,
        finishedAt: retry ? null : sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(heldLease(job));
    if (result.rowCount === 1 && summary)
      await db
        .update(syncRuns)
        .set({ summary })
        .where(eq(syncRuns.jobId, job.id));
    return result.rowCount === 1;
  });
}

export function listSyncHealth(workspaceId: string, integrationKey?: string) {
  return withWorkspaceDb(workspaceId, (db) =>
    db
      .selectDistinctOn([syncRuns.integrationKey], {
        integrationKey: syncRuns.integrationKey,
        state: backgroundJobs.state,
        lastError: backgroundJobs.lastError,
        attempts: backgroundJobs.attempts,
        updatedAt: backgroundJobs.updatedAt,
        summary: syncRuns.summary,
      })
      .from(syncRuns)
      .innerJoin(
        backgroundJobs,
        and(
          eq(syncRuns.workspaceId, backgroundJobs.workspaceId),
          eq(syncRuns.jobId, backgroundJobs.id),
        ),
      )
      .where(
        and(
          eq(syncRuns.workspaceId, workspaceId),
          integrationKey
            ? eq(syncRuns.integrationKey, integrationKey)
            : undefined,
        ),
      )
      .orderBy(
        asc(syncRuns.integrationKey),
        desc(syncRuns.createdAt),
        asc(syncRuns.jobId),
      ),
  );
}

export type SyncHealth = Awaited<ReturnType<typeof listSyncHealth>>[number];
export const workspaceSyncKinds = ["calendar_sync", "context_index"] as const;
