import { setTimeout } from "node:timers/promises";
import { closeDatabasePools } from "./db";
import { assertProductionEnv } from "./lib/env-check";
import { loadExtensions } from "./lib/extensions/load";
import type { JobLane } from "./lib/job-store";
import {
  enqueueScheduledJobs,
  listWorkerWorkspaces,
  processNextJob,
} from "./lib/job-worker";
import { logger } from "./lib/logger";
import {
  recordWorkerHeartbeat,
  WORKER_HEARTBEAT_INTERVAL_MS,
} from "./lib/worker-heartbeat";

const log = logger.child({ component: "worker" });

async function runLane(lane: JobLane, signal: AbortSignal) {
  while (!signal.aborted) {
    let processed = false;
    try {
      for (const { id } of await listWorkerWorkspaces()) {
        if (signal.aborted) break;
        await enqueueScheduledJobs(id, Date.now(), lane);
        if (signal.aborted) break;
        processed = (await processNextJob(id, undefined, lane)) || processed;
      }
    } catch {
      log.error("Background job polling failed. Retrying.", { lane });
      processed = false;
    }
    if (!processed)
      await setTimeout(1000, undefined, { signal }).catch((cause) => {
        if (!signal.aborted) throw cause;
      });
  }
}

async function runHeartbeat(signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      await recordWorkerHeartbeat();
    } catch {
      log.warn("Could not record worker heartbeat. Retrying.");
    }
    await setTimeout(WORKER_HEARTBEAT_INTERVAL_MS, undefined, { signal }).catch(
      (cause) => {
        if (!signal.aborted) throw cause;
      },
    );
  }
}

async function main() {
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await loadExtensions();
    log.info("Background job worker started.");
    // Keep the pre-call deadline independent of long-running bulk work.
    await Promise.all([
      runLane("general", shutdown.signal),
      runLane("pre_call", shutdown.signal),
      runHeartbeat(shutdown.signal),
    ]);
  } finally {
    shutdown.abort();
    await closeDatabasePools();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

function boot() {
  try {
    assertProductionEnv();
  } catch {
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    log.error("Set DATABASE_URL before starting the worker.");
    process.exitCode = 1;
    return;
  }
  void main().catch(() => {
    log.error("Background job worker failed.");
    process.exitCode = 1;
  });
}

boot();
