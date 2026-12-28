import { sql, type SQL } from "drizzle-orm";
import { entries } from "../../../../drizzle/meta/_journal.json";
import { version } from "../../../../package.json";
import { getDb } from "@/db";
import { workerHeartbeat } from "@/db/schema";
import type { ReadinessResponse } from "@/lib/health";
import { logger } from "@/lib/logger";
import { workerHeartbeatMaxAgeSeconds } from "@/lib/worker-heartbeat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const log = logger.child({ component: "readiness" });
const migrationTimes = entries.map(({ when }) => when);

async function probe<T>(check: () => Promise<T>) {
  try {
    return await check();
  } catch {
    return "error" as const;
  }
}

function readRuntimeMetadata<T extends Record<string, unknown>>(
  db: NonNullable<ReturnType<typeof getDb>>,
  query: SQL,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE rigour_app`);
    return tx.execute<T>(query);
  });
}

async function readinessChecks(): Promise<ReadinessResponse["checks"]> {
  const db = await probe(async () => {
    const db = getDb();
    await db?.execute(sql`SELECT 1`);
    return db;
  });
  if (db === "error" || !db)
    return {
      database: db === "error" ? "error" : "not_configured",
      pgvector: "skipped",
      migrations: "skipped",
      worker: "skipped",
    };

  const [pgvector, migrations, worker] = await Promise.all([
    probe(async () => {
      const { rows } = await db.execute<{ installed: boolean }>(sql`
        SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector') AS installed
      `);
      return rows[0].installed ? ("installed" as const) : ("missing" as const);
    }),
    probe(async () => {
      const { rows } = await readRuntimeMetadata<{ applied: boolean }>(
        db,
        sql`
        SELECT COUNT(DISTINCT created_at) = ${migrationTimes.length} AS applied
        FROM drizzle.__drizzle_migrations
        WHERE created_at IN (${sql.join(
          migrationTimes.map((when) => sql`${when}`),
          sql`, `,
        )})
      `,
      );
      return rows[0].applied ? ("applied" as const) : ("pending" as const);
    }),
    probe(async () => {
      const { rows } = await readRuntimeMetadata<{ fresh: boolean }>(
        db,
        sql`
        SELECT EXTRACT(EPOCH FROM statement_timestamp() - seen_at) <=
          ${workerHeartbeatMaxAgeSeconds()} AS fresh
        FROM ${workerHeartbeat}
        WHERE id = 1
      `,
      );
      if (!rows.length) return "missing" as const;
      return rows[0].fresh ? ("fresh" as const) : ("stale" as const);
    }),
  ]);

  return { database: "connected", pgvector, migrations, worker };
}

export async function GET() {
  const checks = await readinessChecks();
  const ready =
    checks.database === "connected" &&
    checks.pgvector === "installed" &&
    checks.migrations === "applied" &&
    checks.worker === "fresh";
  if (!ready) log.warn("Readiness check failed.", { checks });

  return Response.json(
    {
      status: ready ? "ok" : "error",
      app: "rigour",
      version,
      timestamp: new Date().toISOString(),
      checks,
    } satisfies ReadinessResponse,
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
