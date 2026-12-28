import { setTimeout } from "node:timers/promises";
import { closeDatabasePools } from "./db";
import { loadExtensions } from "./lib/extensions/load";
import {
  enqueueScheduledJobs,
  listWorkerWorkspaces,
  processNextJob,
} from "./lib/job-worker";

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
    while (!shutdown.signal.aborted) {
      let processed = false;
      try {
        for (const { id } of await listWorkerWorkspaces()) {
          if (shutdown.signal.aborted) break;
          await enqueueScheduledJobs(id);
          if (shutdown.signal.aborted) break;
          processed = (await processNextJob(id)) || processed;
        }
      } catch {
        console.error("Background job polling failed. Retrying.");
        processed = false;
      }
      if (!processed)
        await setTimeout(1000, undefined, { signal: shutdown.signal }).catch(
          (cause) => {
            if (!shutdown.signal.aborted) throw cause;
          },
        );
    }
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
