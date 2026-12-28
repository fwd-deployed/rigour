import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "./auth";
import type { SessionUser, WorkspaceRole } from "./auth-store";
import {
  hasWorkspaceRole,
  requireCurrentWorkspaceRole,
  requireWorkspaceRole,
} from "./rbac";
import { currentUser, resolveSession } from "./session";

vi.mock("./session");

const user: SessionUser = {
  id: "user",
  name: "Viewer",
  email: "viewer@example.test",
  workspaceId: "workspace",
  role: "viewer",
  emailVerifiedAt: null,
};
const token = "session-token";
const url = "http://localhost/api/team";
const request = new NextRequest(url, {
  headers: { cookie: `${SESSION_COOKIE}=${token}` },
});
const roles: WorkspaceRole[] = ["viewer", "member", "admin", "owner"];

beforeEach(() => vi.resetAllMocks());

describe("hasWorkspaceRole", () => {
  it.each<[WorkspaceRole, boolean[]]>([
    ["viewer", [true, false, false, false]],
    ["member", [true, true, false, false]],
    ["admin", [true, true, true, false]],
    ["owner", [true, true, true, true]],
  ])("compares %s against all four role thresholds", (role, expected) => {
    expect(roles.map((minimum) => hasWorkspaceRole(role, minimum))).toEqual(
      expected,
    );
  });
});

describe("requireWorkspaceRole", () => {
  it.each([
    [new NextRequest(url), undefined],
    [request, token],
  ])("returns 401 when there is no valid session", async (req, value) => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    const result = await requireWorkspaceRole(req, "admin");
    expect(resolveSession).toHaveBeenCalledWith(value);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected a 401 response");
    expect(result.response.status).toBe(401);
    expect(result.response.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.response.json()).toEqual({
      error: "Sign in to continue.",
    });
  });

  it("returns 403 when the role is too low", async () => {
    vi.mocked(resolveSession).mockResolvedValue(user);
    const result = await requireWorkspaceRole(request, "member");
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected a 403 response");
    expect(result.response.status).toBe(403);
    expect(result.response.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.response.json()).toEqual({
      error: "You don't have permission to perform this action.",
    });
  });

  it("returns the session user when the role meets the default minimum", async () => {
    vi.mocked(resolveSession).mockResolvedValue(user);
    expect(await requireWorkspaceRole(request)).toEqual({ ok: true, user });
  });

  it("lets the handler distinguish session lookup failures from denial", async () => {
    const failure = new Error("database unavailable");
    vi.mocked(resolveSession).mockRejectedValue(failure);
    await expect(requireWorkspaceRole(request)).rejects.toBe(failure);
  });
});

describe("requireCurrentWorkspaceRole", () => {
  it("returns the current user only if their role is sufficient", async () => {
    vi.mocked(currentUser).mockResolvedValue(user);
    await expect(requireCurrentWorkspaceRole("viewer")).resolves.toBe(user);
    await expect(requireCurrentWorkspaceRole("admin")).resolves.toBeNull();
  });

  it("returns null without a current user", async () => {
    vi.mocked(currentUser).mockResolvedValue(null);
    await expect(requireCurrentWorkspaceRole("viewer")).resolves.toBeNull();
  });
});
