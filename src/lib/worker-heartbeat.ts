import { sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { workerHeartbeat } from "@/db/schema";

export const WORKER_HEARTBEAT_INTERVAL_MS = 10_000;
const DEFAULT_MAX_AGE_SECONDS = 30;

export function workerHeartbeatMaxAgeSeconds() {
  const value = Number(process.env.WORKER_HEARTBEAT_MAX_AGE_SECONDS);
  return Number.isSafeInteger(value) &&
    value >= (2 * WORKER_HEARTBEAT_INTERVAL_MS) / 1000
    ? value
    : DEFAULT_MAX_AGE_SECONDS;
}

export async function recordWorkerHeartbeat() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable.");
  const seenAt = sql`statement_timestamp()`;
  await db
    .insert(workerHeartbeat)
    .values({ id: 1, seenAt })
    .onConflictDoUpdate({ target: workerHeartbeat.id, set: { seenAt } });
}
