import { sql } from "drizzle-orm";
import { version } from "../../../../package.json";
import { getSystemDb } from "@/db";
import type { DatabaseStatus, HealthResponse } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let database: DatabaseStatus = "not_configured";
  try {
    const db = getSystemDb();
    if (db) {
      await db.execute(sql`SELECT 1`);
      database = "connected";
    }
  } catch {
    database = "error";
  }

  const failed = database === "error";
  return Response.json(
    {
      status: failed ? "error" : "ok",
      app: "rigour",
      version,
      database,
      timestamp: new Date().toISOString(),
    } satisfies HealthResponse,
    {
      status: failed ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
