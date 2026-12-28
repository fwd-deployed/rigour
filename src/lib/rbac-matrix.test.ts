import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import {
  GET as readAccounts,
  POST as createAccount,
} from "@/app/api/accounts/route";
import {
  GET as readSettings,
  PUT as saveSettings,
} from "@/app/api/settings/ai/route";
import { POST as createToken } from "@/app/api/settings/tokens/route";
import { POST as invite } from "@/app/api/settings/team/invites/route";
import { PATCH as changeRole } from "@/app/api/settings/team/members/[userId]/route";
import * as accounts from "./account-store";
import type { SessionUser, WorkspaceRole } from "./auth-store";
import * as settings from "./ai/settings";
import { createApiToken } from "./mcp/tokens";
import { resolveSession } from "./session";
import * as team from "./team-store";

vi.mock("./account-store", () => ({
  listAccounts: vi.fn(() => []),
  createAccount: vi.fn(() => ({ name: "Acme" })),
}));
vi.mock("./ai/settings", () => ({
  getAiSettings: vi.fn(() => ({})),
  saveAiSettings: vi.fn(),
}));
vi.mock("./mcp/tokens", () => ({ createApiToken: vi.fn(() => ({})) }));
vi.mock("./team-store", () => ({
  createWorkspaceInvite: vi.fn(() => ({
    status: "created",
    invite: {},
    workspaceName: "Test workspace",
    token: "fake-token",
  })),
  updateWorkspaceMemberRole: vi.fn(),
}));
vi.mock("./email", () => ({ sendWorkspaceInviteEmail: vi.fn() }));
vi.mock("./session");
vi.mock("./audit", () => ({ recordAuditEvent: vi.fn() }));

const userId = "7269676f-7572-4000-8000-000000000001";
const actor: Omit<SessionUser, "role"> = {
  id: "7269676f-7572-4000-8000-000000000002",
  workspaceId: "7269676f-7572-4000-8000-000000000003",
  email: "actor@example.test",
  name: "Test actor",
  emailVerifiedAt: null,
};

function request(method: string, path: string, data?: object) {
  return new NextRequest(`http://localhost/api/${path}`, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
}

beforeEach(() => vi.clearAllMocks());

it.each<[WorkspaceRole | null, number, number, number, number]>([
  [null, 401, 401, 401, 401],
  ["viewer", 200, 403, 403, 403],
  ["member", 200, 201, 403, 403],
  ["admin", 200, 201, 200, 201],
  ["owner", 200, 201, 200, 201],
])(
  "%s: CRM reads and writes, settings, tokens, and invites",
  async (role, read, write, config, create) => {
    vi.mocked(resolveSession).mockResolvedValue(
      role ? { ...actor, role } : null,
    );
    expect((await readAccounts(request("GET", "accounts"))).status).toBe(read);
    expect(
      (
        await createAccount(
          request("POST", "accounts", { name: "Acme", tier: "Enterprise" }),
        )
      ).status,
    ).toBe(write);
    expect((await readSettings(request("GET", "settings/ai"))).status).toBe(
      config,
    );
    expect((await saveSettings(request("PUT", "settings/ai", {}))).status).toBe(
      config,
    );
    expect(
      (
        await createToken(
          request("POST", "settings/tokens", { name: "Integration" }),
        )
      ).status,
    ).toBe(create);
    expect(
      (
        await invite(
          request("POST", "settings/team/invites", {
            email: "invitee@example.test",
            role: "viewer",
          }),
        )
      ).status,
    ).toBe(create);
    expect(accounts.createAccount).toHaveBeenCalledTimes(write === 201 ? 1 : 0);
    expect(settings.saveAiSettings).toHaveBeenCalledTimes(
      config === 200 ? 1 : 0,
    );
    expect(createApiToken).toHaveBeenCalledTimes(create === 201 ? 1 : 0);
    expect(team.createWorkspaceInvite).toHaveBeenCalledTimes(
      create === 201 ? 1 : 0,
    );
  },
);

it.each(["admin", "owner"] as const)(
  "%s: assigning and demoting an owner",
  async (role) => {
    vi.mocked(resolveSession).mockResolvedValue({ ...actor, role });
    vi.mocked(team.updateWorkspaceMemberRole).mockResolvedValue(
      role === "owner" ? "updated" : "forbidden",
    );
    for (const newRole of ["owner", "admin"] as const) {
      const response = await changeRole(
        request("PATCH", `settings/team/members/${userId}`, { role: newRole }),
        { params: Promise.resolve({ userId }) },
      );
      expect(response.status).toBe(role === "owner" ? 200 : 403);
      expect(team.updateWorkspaceMemberRole).toHaveBeenLastCalledWith({
        workspaceId: actor.workspaceId,
        targetUserId: userId,
        actorUserId: actor.id,
        newRole,
      });
    }
    const response = await invite(
      request("POST", "settings/team/invites", {
        email: "new-owner@example.test",
        role: "owner",
      }),
    );
    expect(response.status).toBe(role === "owner" ? 201 : 403);
  },
);
