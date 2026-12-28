import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "@/lib/accounts";
import {
  enqueueJob,
  listSyncHealth,
  workspaceSyncKinds,
} from "@/lib/job-store";
import { requireWorkspaceRole } from "@/lib/rbac";

function json(body: object | null, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function workspaceKind(key: string | null) {
  return workspaceSyncKinds.find((kind) => kind === key);
}

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get("key");
  const slack = key?.startsWith("slack:") && isUuid(key.slice(6));
  if (!key || (!slack && !workspaceKind(key)))
    return json({ error: "Integration not found." }, 404);
  const auth = await requireWorkspaceRole(request, slack ? "admin" : "viewer");
  if (!auth.ok) return auth.response;
  const [health] = await listSyncHealth(auth.user.workspaceId, key);
  return json(health ?? null);
}

export async function POST(request: NextRequest) {
  const auth = await requireWorkspaceRole(request, "member");
  if (!auth.ok) return auth.response;
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return json({ error: "Expected a JSON request." }, 415);
  const kind = workspaceKind(request.nextUrl.searchParams.get("key"));
  if (!kind) return json({ error: "Integration not found." }, 404);
  try {
    await withWorkspaceDb(auth.user.workspaceId, (db) =>
      enqueueJob(db, { kind, activeKey: kind, integrationKey: kind }),
    );
    return json({ ok: true }, 202);
  } catch {
    return json({ error: "Could not queue the sync. Try again shortly." }, 503);
  }
}
