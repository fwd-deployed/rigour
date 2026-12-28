import { version } from "../../../../package.json";
import type { HealthResponse } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    {
      status: "ok",
      app: "rigour",
      version,
      timestamp: new Date().toISOString(),
    } satisfies HealthResponse,
    { headers: { "Cache-Control": "no-store" } },
  );
}
