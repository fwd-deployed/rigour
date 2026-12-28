import type { NextRequest } from "next/server";
import { listAuditEvents } from "@/lib/audit";
import { requireWorkspaceRole } from "@/lib/rbac";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    if (!auth.ok) return auth.response;
    return Response.json(
      { events: await listAuditEvents(auth.user.workspaceId) },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Audit history is unavailable." },
      { status: 503, headers },
    );
  }
}
