import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET as detail, PATCH } from "@/app/api/accounts/[id]/route";
import { GET, POST } from "@/app/api/accounts/route";
import * as store from "./account-store";
import { resolveSession } from "./session";

vi.mock("./account-store");
vi.mock("./session");

const user = {
  id: "7269676f-7572-4000-8000-000000000001",
  name: "Alex Rivera",
  email: "alex@example.com",
  workspaceId: "test-workspace",
  role: "member" as const,
  emailVerifiedAt: null,
};
const id = "7269676f-7572-4000-8000-000000000002";
const context = { params: Promise.resolve({ id }) };
const fields = { name: "Northstar", tier: "Enterprise" } as const;

function request(method = "GET", suffix = "", body?: unknown) {
  return new NextRequest(`http://localhost/api/accounts${suffix}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveSession).mockResolvedValue(user);
});

describe("Accounts routes", () => {
  it("requires an authenticated session for every method", async () => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    const results = await Promise.all([
      GET(request()),
      POST(request("POST", "", fields)),
      detail(request(), context),
      PATCH(request("PATCH", "", fields), context),
      DELETE(request("DELETE"), context),
    ]);
    expect(results.map(({ status }) => status)).toEqual([
      401, 401, 401, 401, 401,
    ]);
    for (const fn of [
      store.listAccounts,
      store.createAccount,
      store.getAccount,
      store.updateAccount,
      store.archiveAccount,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it("passes validated filters to the store and returns an empty list when none match", async () => {
    vi.mocked(store.listAccounts).mockResolvedValue([]);
    const response = await GET(
      request(
        "GET",
        `?health=Red&tier=Mid-Market&owner=${user.id}&q=%20north%20`,
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accounts: [] });
    expect(store.listAccounts).toHaveBeenCalledWith({
      health: "Red",
      tier: "Mid-Market",
      owner: user.id,
      q: "north",
    });
    expect((await GET(request("GET", "?health=blue"))).status).toBe(400);
    expect(store.listAccounts).toHaveBeenCalledTimes(1);
  });

  it("creates an account with optional fields omitted and returns owner info", async () => {
    const account = {
      ...fields,
      id,
      workspaceId: "workspace-1",
      health: "Green",
      fdeOwnerId: user.id,
      fdeOwner: { id: user.id, name: user.name },
      domain: null,
      industry: null,
      arr: null,
      partnerOwner: null,
      slackChannelUrl: null,
      docsUrl: null,
      environmentNotes: null,
      lastActivityAt: null,
      archivedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as const;
    vi.mocked(store.createAccount).mockResolvedValue(account);
    const response = await POST(
      request("POST", "", { ...fields, name: " Northstar " }),
    );
    expect(response.status).toBe(201);
    expect(store.createAccount).toHaveBeenCalledWith({
      ...fields,
      health: "Green",
      fdeOwnerId: user.id,
      domain: null,
      industry: null,
      arr: null,
      partnerOwner: null,
      slackChannelUrl: null,
      docsUrl: null,
      environmentNotes: null,
    });
    expect(await response.json()).toMatchObject({
      account: {
        name: "Northstar",
        fdeOwner: { id: user.id, name: user.name },
      },
    });
    vi.mocked(store.listAccounts).mockResolvedValue([account]);
    expect(await (await GET(request())).json()).toMatchObject({
      accounts: [{ id, fdeOwner: account.fdeOwner }],
    });
    vi.mocked(store.getAccount).mockResolvedValue(account);
    expect(await (await detail(request(), context)).json()).toMatchObject({
      account: { id },
    });
    vi.mocked(store.updateAccount).mockResolvedValue({
      ...account,
      health: "Yellow",
      arr: 0,
      updatedAt: new Date("2026-12-01"),
    });
    const update = await PATCH(
      request("PATCH", "", { health: "Yellow", arr: 0, docsUrl: "" }),
      context,
    );
    expect(update.status).toBe(200);
    expect(store.updateAccount).toHaveBeenCalledWith(id, {
      health: "Yellow",
      arr: 0,
      docsUrl: null,
    });
    expect(await update.json()).toMatchObject({
      account: {
        health: "Yellow",
        arr: 0,
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    });
  });

  it.each([
    {},
    { ...fields, name: " " },
    { ...fields, tier: "Invalid tier" },
    { ...fields, health: "Amber" },
    { ...fields, domain: "https://example.com/path" },
    { ...fields, docsUrl: "javascript:void(0)" },
    { ...fields, slackChannelUrl: "https://name:password@example.com/" },
    { ...fields, arr: -1 },
    { ...fields, arr: 1.5 },
    { ...fields, arr: 2147483648 },
    { ...fields, fdeOwnerId: "not-a-uuid" },
  ])("rejects invalid create fields: %j", async (body) => {
    expect((await POST(request("POST", "", body))).status).toBe(400);
    expect(store.createAccount).not.toHaveBeenCalled();
  });

  it("rejects invalid updates and IDs before accessing the store", async () => {
    expect((await PATCH(request("PATCH", "", {}), context)).status).toBe(400);
    expect(
      (await PATCH(request("PATCH", "", { arr: -1 }), context)).status,
    ).toBe(400);
    expect(store.updateAccount).not.toHaveBeenCalled();
    expect(
      (await detail(request(), { params: Promise.resolve({ id: "invalid" }) }))
        .status,
    ).toBe(400);
    expect(store.getAccount).not.toHaveBeenCalled();
  });

  it("archives an existing account and returns 404 on repeat or missing records", async () => {
    vi.mocked(store.archiveAccount)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    expect((await DELETE(request("DELETE"), context)).status).toBe(204);
    expect(store.archiveAccount).toHaveBeenCalledWith(id);
    expect((await DELETE(request("DELETE"), context)).status).toBe(404);
    expect((await detail(request(), context)).status).toBe(404);
    expect(
      (await PATCH(request("PATCH", "", { name: "Missing" }), context)).status,
    ).toBe(404);
  });

  it("handles domain conflicts, nonexistent owners, and unreachable data without leaking store details", async () => {
    for (const [code, status] of [
      ["23505", 409],
      ["23503", 400],
      ["other", 503],
    ] as const) {
      vi.mocked(store.createAccount).mockRejectedValueOnce(
        new Error("internal details", { cause: { code } }),
      );
      const response = await POST(request("POST", "", fields));
      expect(response.status).toBe(status);
      expect(await response.text()).not.toContain("internal details");
    }
  });
});
