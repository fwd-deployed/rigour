import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as preview } from "@/app/api/invites/route";
import { POST as accept } from "@/app/api/invites/accept/route";
import { GET as team } from "@/app/api/settings/team/route";
import { POST as invite } from "@/app/api/settings/team/invites/route";
import { DELETE as revoke } from "@/app/api/settings/team/invites/[id]/route";
import {
  PATCH as update,
  DELETE as remove,
} from "@/app/api/settings/team/members/[userId]/route";
import { createOpaqueToken, SESSION_COOKIE } from "./auth";
import type { SessionUser } from "./auth-store";
import { sendWorkspaceInviteEmail } from "./email";
import {
  getExtensions,
  registerExtensions,
  resetExtensions,
} from "./extensions/registry";
import { resolveSession } from "./session";
import * as store from "./team-store";

vi.mock("./team-store");
vi.mock("./session");
vi.mock("./email");
vi.mock("./audit", () => ({ recordAuditEvent: vi.fn() }));

const id = "7269676f-7572-4000-8000-000000000001";
const actor: SessionUser = {
  id,
  workspaceId: "workspace",
  role: "owner",
  name: "Owner",
  email: "owner@example.test",
  emailVerifiedAt: null,
};
const token = createOpaqueToken();
const expiresAt = new Date("2030-05-01");
const invited = {
  id,
  email: "invitee@example.test",
  role: "member",
  createdAt: new Date(),
  expiresAt,
} as const;
const invitation = {
  workspaceName: "The Team",
  email: invited.email,
  role: invited.role,
  expiresAt,
  existingUser: false,
};

function request(method = "GET", body?: object) {
  return new NextRequest(`http://localhost/api/settings/team?token=${token}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_URL", "https://rigour.example");
  vi.mocked(resolveSession).mockResolvedValue(actor);
});

afterEach(() => {
  resetExtensions();
  vi.unstubAllEnvs();
});

describe("team endpoints", () => {
  it.each(["viewer", "member", "admin", "owner"] as const)(
    "lists teams for %s with invites only for managers",
    async (role) => {
      vi.mocked(resolveSession).mockResolvedValue({ ...actor, role });
      vi.mocked(store.listWorkspaceTeam).mockResolvedValue({
        members: [],
        invites: [],
      });
      const response = await team(request());
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ members: [], invites: [] });
      expect(store.listWorkspaceTeam).toHaveBeenCalledWith(
        actor.workspaceId,
        role === "admin" || role === "owner",
      );
    },
  );

  it("denies unsigned reads and member mutations", async () => {
    vi.mocked(resolveSession)
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ ...actor, role: "member" });
    expect((await team(request())).status).toBe(401);
    const results = await Promise.all([
      invite(request("POST", invited)),
      revoke(request("DELETE"), { params: Promise.resolve({ id }) }),
      update(request("PATCH", { role: "viewer" }), {
        params: Promise.resolve({ userId: id }),
      }),
      remove(request("DELETE"), { params: Promise.resolve({ userId: id }) }),
    ]);
    expect(results.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect(store.createWorkspaceInvite).not.toHaveBeenCalled();
    expect(store.updateWorkspaceMemberRole).not.toHaveBeenCalled();
  });

  it("checks seats, protects owner invitations, and sends a canonical link without exposing the token", async () => {
    const checkSeatLimit = vi
      .fn()
      .mockResolvedValueOnce({ allowed: false, reason: "Workspace full" })
      .mockResolvedValue({ allowed: true });
    registerExtensions({
      entitlements: { ...getExtensions().entitlements, checkSeatLimit },
    });
    vi.mocked(resolveSession).mockResolvedValueOnce({
      ...actor,
      role: "admin",
    });
    expect(
      (await invite(request("POST", { ...invited, role: "owner" }))).status,
    ).toBe(403);
    expect(checkSeatLimit).not.toHaveBeenCalled();
    const denied = await invite(request("POST", invited));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "Workspace full" });
    expect(store.createWorkspaceInvite).not.toHaveBeenCalled();
    vi.mocked(store.createWorkspaceInvite).mockResolvedValue({
      status: "created",
      invite: invited,
      token,
      workspaceName: invitation.workspaceName,
    });
    const sent = await invite(
      request("POST", {
        ...invited,
        email: ` ${invited.email.toUpperCase()} `,
      }),
    );
    expect(sent.status).toBe(201);
    expect(await sent.text()).not.toContain(token);
    expect(checkSeatLimit).toHaveBeenCalledWith(actor.workspaceId);
    expect(store.createWorkspaceInvite).toHaveBeenCalledWith({
      workspaceId: actor.workspaceId,
      email: invited.email,
      role: invited.role,
      invitedByUserId: actor.id,
    });
    expect(sendWorkspaceInviteEmail).toHaveBeenCalledWith({
      to: invited.email,
      workspaceName: invitation.workspaceName,
      inviterName: actor.name,
      role: invited.role,
      inviteUrl: `https://rigour.example/invite?token=${token}`,
    });
  });

  it("scopes revocation and member mutations and maps expected errors", async () => {
    vi.mocked(store.revokeWorkspaceInvite)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const inviteContext = { params: Promise.resolve({ id }) };
    expect((await revoke(request("DELETE"), inviteContext)).status).toBe(200);
    expect((await revoke(request("DELETE"), inviteContext)).status).toBe(404);
    expect(store.revokeWorkspaceInvite).toHaveBeenCalledWith(
      actor.workspaceId,
      id,
    );
    const memberContext = { params: Promise.resolve({ userId: id }) };
    vi.mocked(store.updateWorkspaceMemberRole)
      .mockResolvedValueOnce("forbidden")
      .mockResolvedValueOnce("updated");
    expect(
      (await update(request("PATCH", { role: "bogus" }), memberContext)).status,
    ).toBe(400);
    expect(
      (await update(request("PATCH", { role: "viewer" }), memberContext))
        .status,
    ).toBe(403);
    expect(
      (await update(request("PATCH", { role: "viewer" }), memberContext))
        .status,
    ).toBe(200);
    expect(store.updateWorkspaceMemberRole).toHaveBeenCalledWith({
      workspaceId: actor.workspaceId,
      actorUserId: actor.id,
      targetUserId: id,
      newRole: "viewer",
    });
    vi.mocked(store.removeWorkspaceMember)
      .mockResolvedValueOnce("last_owner")
      .mockResolvedValueOnce("removed");
    expect((await remove(request("DELETE"), memberContext)).status).toBe(409);
    expect((await remove(request("DELETE"), memberContext)).status).toBe(200);
  });
});

describe("public invitations", () => {
  it("previews an active invite and rejects a missing or invalid invite", async () => {
    vi.mocked(store.getWorkspaceInviteByToken)
      .mockResolvedValueOnce(invitation)
      .mockResolvedValueOnce(null);
    const response = await preview(request());
    expect(await response.json()).toEqual({
      invite: { ...invitation, expiresAt: expiresAt.toISOString() },
    });
    expect(await preview(request())).toMatchObject({ status: 404 });
    expect(await accept(request("POST", {}))).toMatchObject({ status: 404 });
    expect(store.acceptWorkspaceInvite).not.toHaveBeenCalled();
  });

  it("validates new accounts and returns the provider's seat denial", async () => {
    vi.mocked(store.getWorkspaceInviteByToken).mockResolvedValue(invitation);
    expect(await accept(request("POST", { token }))).toMatchObject({
      status: 400,
    });
    expect(store.acceptWorkspaceInvite).not.toHaveBeenCalled();
    const checkSeatLimit = vi.fn(async () => ({
      allowed: false as const,
      reason: "Workspace full",
    }));
    registerExtensions({
      entitlements: { ...getExtensions().entitlements, checkSeatLimit },
    });
    vi.mocked(store.acceptWorkspaceInvite).mockImplementation(
      async (_, check) => {
        const decision = await check!(actor.workspaceId);
        if (decision.allowed) throw new Error("Expected denial");
        return { status: "seat_limit", reason: decision.reason };
      },
    );
    const response = await accept(
      request("POST", { token, name: "Joiner", password: "Test passphrase" }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Workspace full" });
    expect(checkSeatLimit).toHaveBeenCalledExactlyOnceWith(actor.workspaceId);
  });

  it("sets the new session cookie without requiring credentials for an existing user", async () => {
    vi.mocked(store.getWorkspaceInviteByToken).mockResolvedValue({
      ...invitation,
      existingUser: true,
    });
    const sessionToken = createOpaqueToken();
    vi.mocked(store.acceptWorkspaceInvite).mockResolvedValue({
      status: "accepted",
      workspaceId: actor.workspaceId,
      user: actor,
      sessionToken,
    });
    const response = await accept(request("POST", { token }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      workspaceId: actor.workspaceId,
    });
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({
      value: sessionToken,
      httpOnly: true,
      path: "/",
    });
    expect(store.acceptWorkspaceInvite).toHaveBeenCalledWith(
      { token },
      expect.any(Function),
    );
  });
});
