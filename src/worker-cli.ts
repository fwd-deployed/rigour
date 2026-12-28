import { setTimeout } from "node:timers/promises";
import { closeDatabasePools } from "./db";
import { loadExtensions } from "./lib/extensions/load";
import type { JobLane } from "./lib/job-store";
import {
  enqueueScheduledJobs,
  listWorkerWorkspaces,
  processNextJob,
} from "./lib/job-worker";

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
      console.error(`Background job polling failed (${lane}). Retrying.`);
      processed = false;
    }
    if (!processed)
      await setTimeout(1000, undefined, { signal }).catch((cause) => {
        if (!signal.aborted) throw cause;
      });
  }
}

async function main() {
  if (!process.env.DATABASE_URL)
    throw new Error("Set DATABASE_URL before starting the worker.");
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await loadExtensions();
    console.info("Background job worker started.");
    // Keep the pre-call deadline independent of long-running bulk work.
    await Promise.all([
      runLane("general", shutdown.signal),
      runLane("pre_call", shutdown.signal),
    ]);
  } finally {
    await closeDatabasePools();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

main().catch((cause: unknown) => {
  console.error(
    cause instanceof Error ? cause.message : "Worker startup failed.",
  );
  process.exitCode = 1;
});
