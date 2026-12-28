import { NextResponse, type NextRequest } from "next/server";
import { workspaceRole } from "@/db/schema";
import { isUuid } from "./accounts";
import { recordAuditEvent } from "./audit";
import {
  hashPassword,
  isOpaqueToken,
  SESSION_COOKIE,
  SESSION_TTL,
} from "./auth";
import {
  authLink,
  cookieOptions,
  jsonFields,
  normalizedEmail,
} from "./auth-handlers";
import type { WorkspaceRole } from "./auth-store";
import { sendWorkspaceInviteEmail } from "./email";
import { getExtensions } from "./extensions/registry";
import { hasWorkspaceRole, requireWorkspaceRole } from "./rbac";
import {
  acceptWorkspaceInvite,
  createWorkspaceInvite,
  getWorkspaceInviteByToken,
  listWorkspaceTeam,
  removeWorkspaceMember,
  revokeWorkspaceInvite,
  updateWorkspaceMemberRole,
} from "./team-store";

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

const error = (error: string, status: number) => json({ error }, status);
const unavailable = () =>
  error("Team management is unavailable. Try again.", 503);
const invalidInvite = () =>
  error("This invitation is invalid or has expired.", 404);
const forbidden = () => error("Only owners can manage owner roles.", 403);

function isRole(value: unknown): value is WorkspaceRole {
  return workspaceRole.enumValues.some((role) => role === value);
}

export async function getTeam(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "viewer");
    if (!auth.ok) return auth.response;
    const { user } = auth;
    return json(
      await listWorkspaceTeam(
        user.workspaceId,
        hasWorkspaceRole(user.role, "admin"),
      ),
    );
  } catch {
    return unavailable();
  }
}

export async function postInvite(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const fields = await jsonFields(request);
    if (fields instanceof Response) return fields;
    const email = normalizedEmail(fields.email);
    const { role } = fields;
    if (!email || !isRole(role))
      return error("Enter a valid email address and role.", 400);
    if (role === "owner" && user.role !== "owner") return forbidden();
    const decision = await getExtensions().entitlements.checkSeatLimit(
      user.workspaceId,
    );
    if (!decision.allowed) return error(decision.reason, 403);

    const result = await createWorkspaceInvite({
      workspaceId: user.workspaceId,
      email,
      role,
      invitedByUserId: user.id,
    });
    if (result.status === "already_member")
      return error("This person is already a workspace member.", 409);
    await recordAuditEvent({
      action: "team.invite_created",
      workspaceId: user.workspaceId,
      actorId: user.id,
      target: result.invite.id,
      metadata: { role },
    });
    try {
      await sendWorkspaceInviteEmail({
        to: email,
        workspaceName: result.workspaceName,
        inviterName: user.name,
        role,
        inviteUrl: authLink(request, "/invite", result.token),
      });
    } catch {
      return error(
        "The invitation was created, but the email could not be sent. Invite this person again to retry.",
        503,
      );
    }
    return json({ invite: result.invite }, 201);
  } catch {
    return unavailable();
  }
}

export async function deleteInvite(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    if (!isUuid(id)) return error("Invalid invitation ID.", 400);
    if (!(await revokeWorkspaceInvite(auth.user.workspaceId, id)))
      return invalidInvite();
    await recordAuditEvent({
      action: "team.invite_revoked",
      workspaceId: auth.user.workspaceId,
      actorId: auth.user.id,
      target: id,
    });
    return json({ ok: true });
  } catch {
    return unavailable();
  }
}

type MemberContext = { params: Promise<{ userId: string }> };

async function changeMember(
  request: NextRequest,
  context: MemberContext,
  update: boolean,
) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    if (!auth.ok) return auth.response;
    const { userId: targetUserId } = await context.params;
    if (!isUuid(targetUserId)) return error("Invalid member ID.", 400);
    const target = {
      workspaceId: auth.user.workspaceId,
      actorUserId: auth.user.id,
      targetUserId,
    };
    let status;
    let newRole: WorkspaceRole | undefined;
    if (update) {
      const fields = await jsonFields(request);
      if (fields instanceof Response) return fields;
      if (!isRole(fields.role)) return error("Choose a valid role.", 400);
      newRole = fields.role;
      status = await updateWorkspaceMemberRole({
        ...target,
        newRole: fields.role,
      });
    } else {
      status = await removeWorkspaceMember(target);
    }
    if (status === "forbidden")
      return error("You don't have permission to perform this action.", 403);
    if (status === "last_owner")
      return error("The workspace must have at least one owner.", 409);
    if (status === "not_found")
      return error("Workspace member not found.", 404);
    await recordAuditEvent({
      action: update ? "team.member_role_updated" : "team.member_removed",
      workspaceId: target.workspaceId,
      actorId: target.actorUserId,
      target: targetUserId,
      metadata: newRole ? { role: newRole } : undefined,
    });
    return json({ ok: true });
  } catch {
    return unavailable();
  }
}

export function patchMember(request: NextRequest, context: MemberContext) {
  return changeMember(request, context, true);
}

export function deleteMember(request: NextRequest, context: MemberContext) {
  return changeMember(request, context, false);
}

export async function getInvite(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token");
    const invite = token ? await getWorkspaceInviteByToken(token) : null;
    return invite ? json({ invite }) : invalidInvite();
  } catch {
    return unavailable();
  }
}

export async function postAcceptInvite(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  const { token, password } = fields;
  if (typeof token !== "string" || !isOpaqueToken(token))
    return invalidInvite();

  try {
    const invite = await getWorkspaceInviteByToken(token);
    if (!invite) return invalidInvite();
    let account;
    if (!invite.existingUser) {
      const name = typeof fields.name === "string" ? fields.name.trim() : "";
      if (
        !name ||
        name.length > 100 ||
        name.includes("\0") ||
        typeof password !== "string" ||
        password.length < 12 ||
        Buffer.byteLength(password) > 128
      )
        return error(
          "Enter a name and a password of at least 12 characters and up to 128 bytes.",
          400,
        );
      account = { name, passwordHash: await hashPassword(password) };
    }
    const result = await acceptWorkspaceInvite(
      { token, ...account },
      (workspaceId) => getExtensions().entitlements.checkSeatLimit(workspaceId),
    );
    if (result.status === "invalid") return invalidInvite();
    if (result.status === "needs_account")
      return error("Enter your name and password to continue.", 400);
    if (result.status === "seat_limit") return error(result.reason, 403);
    await recordAuditEvent({
      action: "team.invite_accepted",
      workspaceId: result.workspaceId,
      actorId: result.user.id,
    });
    const response = json({ ok: true, workspaceId: result.workspaceId });
    response.cookies.set(
      SESSION_COOKIE,
      result.sessionToken,
      cookieOptions(request, SESSION_TTL),
    );
    return response;
  } catch {
    return unavailable();
  }
}
