import { asc, eq } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { workspaces } from "@/db/schema";
import { withWorkspaceDb } from "@/db/workspaces";
import { sendDuePreCallBriefs, sendMondayTriage } from "./briefs/deliver";
import { syncCalendar } from "./calendar/store";
import { indexAllAccounts } from "./context-index/store";
import { isHostedMode } from "./deployment-mode";
import {
  claimJob,
  enqueueJob,
  finishJob,
  renewJobLease,
  type Job,
  type JobLane,
  type workspaceSyncKinds,
} from "./job-store";
import { clusterAsks } from "./patterns/store";
import { SlackError } from "./slack-api";
import { handleSlackEvent } from "./slack-events";
import { syncChannel } from "./slack-ingest";

type WorkspaceSyncKind = (typeof workspaceSyncKinds)[number];
type JobOutcome = { summary?: string; error?: string };

type Schedule = {
  kind: Job["kind"];
  intervalMs: number;
  integrationKey?: WorkspaceSyncKind;
};

export function listWorkerWorkspaces() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable.");
  return db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(isHostedMode() ? undefined : eq(workspaces.slug, "default"))
    .orderBy(asc(workspaces.id));
}

function schedules(): Schedule[] {
  const result: Schedule[] = [];
  const interval = (name: string) => {
    const minutes = Number(process.env[name]);
    return Number.isFinite(minutes) && minutes > 0
      ? Math.max(1000, Math.min(minutes * 60_000, 2 ** 31 - 1))
      : 0;
  };
  const context = interval("CONTEXT_INDEX_INTERVAL_MINUTES");
  if (context)
    result.push({
      kind: "context_index",
      intervalMs: context,
      integrationKey: "context_index",
    });
  const patterns = interval("PATTERN_CLUSTER_INTERVAL_MINUTES");
  if (patterns)
    result.push({ kind: "pattern_clustering", intervalMs: patterns });
  if (process.env.BRIEF_SCHEDULE_ENABLED === "true") {
    // The legacy live calendar uses a global credential, not a hosted connection.
    if (!isHostedMode() && process.env.CALENDAR_SYNC_MODE === "live")
      result.push({
        kind: "calendar_sync",
        intervalMs: 300_000,
        integrationKey: "calendar_sync",
      });
    result.push({ kind: "pre_call_briefs", intervalMs: 60_000 });
    result.push({ kind: "monday_triage", intervalMs: 60_000 });
  }
  return result;
}

export async function enqueueScheduledJobs(
  workspaceId: string,
  now = Date.now(),
  lane?: JobLane,
) {
  const due = schedules().filter(
    ({ kind }) =>
      !lane || (kind === "pre_call_briefs") === (lane === "pre_call"),
  );
  if (!due.length) return;
  return withWorkspaceDb(workspaceId, async (db) => {
    for (const { kind, intervalMs, integrationKey } of due) {
      await enqueueJob(db, {
        kind,
        activeKey: kind,
        integrationKey,
        scheduleKey: `${kind}:${intervalMs}:${Math.floor(now / intervalMs)}`,
      });
    }
  });
}

const failureMessages: Record<Job["kind"], string> = {
  slack_event: "Slack event processing failed.",
  slack_sync:
    "Slack channel sync failed. Check the connection and channel access.",
  calendar_sync:
    "Calendar sync failed. Check the calendar ID and access token.",
  context_index:
    "Context indexing failed. Check the configured sources and embedding provider.",
  pattern_clustering: "Pattern clustering failed.",
  pre_call_briefs: "Pre-call brief delivery failed.",
  monday_triage: "Monday triage delivery failed.",
};

function jobError(job: Job, cause: unknown) {
  if (
    cause instanceof SlackError &&
    /^(invalid_auth|token_revoked|token_expired|invalid_refresh_token|not_in_channel|channel_not_found|missing_scope|http_\d{3})$/.test(
      cause.code,
    )
  )
    return `${failureMessages[job.kind]} (Slack: ${cause.code})`;
  return failureMessages[job.kind];
}

async function runJob(job: Job): Promise<JobOutcome | void> {
  if (job.kind === "slack_event") {
    await handleSlackEvent(job.payload, job.workspaceId);
    return;
  }
  if (job.kind === "slack_sync") {
    if (typeof job.payload.mappingId !== "string")
      throw new Error("Missing mapping ID.");
    await syncChannel(job.payload.mappingId, job.workspaceId);
    return;
  }
  return withWorkspaceDb(job.workspaceId, async () => {
    switch (job.kind) {
      case "calendar_sync": {
        const { events, matched } = await syncCalendar();
        return {
          summary: `Synced ${events} events; ${matched} matched an account.`,
        };
      }
      case "context_index": {
        const { documents, errors } = await indexAllAccounts();
        return errors.length
          ? {
              error: `${failureMessages.context_index} (${errors.length} source errors.)`,
            }
          : { summary: `Indexed ${documents} documents.` };
      }
      case "pattern_clustering":
        await clusterAsks();
        return;
      case "pre_call_briefs":
        await sendDuePreCallBriefs();
        return;
      case "monday_triage":
        await sendMondayTriage();
        return;
    }
  });
}

export async function processNextJob(
  workspaceId: string,
  handler = runJob,
  lane?: JobLane,
) {
  const job = await claimJob(workspaceId, lane);
  if (!job) return false;
  let renewal: Promise<unknown> | undefined;
  const heartbeat = setInterval(() => {
    if (renewal) return;
    renewal = renewJobLease(job)
      .then((renewed) => {
        if (!renewed) clearInterval(heartbeat);
      })
      .catch(() => console.error(`Could not renew lease for job ${job.id}.`))
      .finally(() => {
        renewal = undefined;
      });
  }, 30_000).unref();
  let outcome: JobOutcome | void;
  try {
    outcome = await handler(job);
  } catch (cause) {
    outcome = { error: jobError(job, cause) };
  } finally {
    clearInterval(heartbeat);
    await renewal;
  }
  if (outcome?.error)
    console.error(
      `Job ${job.id} (${job.kind}), attempt ${job.attempts}/${job.maxAttempts}: ${outcome.error}`,
    );
  if (!(await finishJob(job, outcome?.error, outcome?.summary)))
    console.error(`Could not finish job ${job.id}: lease was lost.`);
  return true;
}
