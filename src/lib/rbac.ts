import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./auth";
import type { SessionUser, WorkspaceRole } from "./auth-store";
import { currentUser, resolveSession } from "./session";

const roleRank: Record<WorkspaceRole, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export function hasWorkspaceRole(
  role: WorkspaceRole,
  minRole: WorkspaceRole,
): boolean {
  return roleRank[role] >= roleRank[minRole];
}

type WorkspaceRoleResult =
  { ok: true; user: SessionUser } | { ok: false; response: NextResponse };

function denied(error: string, status: 401 | 403): WorkspaceRoleResult {
  return {
    ok: false,
    response: NextResponse.json(
      { error },
      { status, headers: { "Cache-Control": "no-store" } },
    ),
  };
}

export async function requireWorkspaceRole(
  request: NextRequest,
  minRole: WorkspaceRole = "viewer",
): Promise<WorkspaceRoleResult> {
  const user = await resolveSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return denied("Sign in to continue.", 401);
  if (!hasWorkspaceRole(user.role, minRole))
    return denied("You don't have permission to perform this action.", 403);
  return { ok: true, user };
}

export async function requireCurrentWorkspaceRole(minRole: WorkspaceRole) {
  const user = await currentUser();
  return user && hasWorkspaceRole(user.role, minRole) ? user : null;
}
