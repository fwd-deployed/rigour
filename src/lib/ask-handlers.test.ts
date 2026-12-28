import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "@/app/api/asks/[id]/route";
import { GET, POST } from "@/app/api/asks/route";
import { patchAsk } from "./ask-handlers";
import * as store from "./ask-store";
import { parseAskFields } from "./ask-validation";
import { askFormFields } from "./asks";
import { resolveSession } from "./session";

vi.mock("./ask-store");
vi.mock("./session");

const accountId = "7269676f-7572-4000-8000-000000000101";
const useCaseId = "7269676f-7572-4000-8000-000000000201";
const id = "7269676f-7572-4000-8000-000000000401";
const context = { params: Promise.resolve({ id }) };
const fields = {
  accountId,
  useCaseId,
  title: "Confirm cutover",
  kind: "Blocker",
  status: "Blocked",
  waitingOn: "Customer",
  priority: "P0",
} as const;
const ask = {
  ...fields,
  id,
  workspaceId: "workspace-1",
  description: null,
  tags: [],
  externalUrl: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function request(method = "GET", body?: unknown, query = "") {
  return new NextRequest(`http://localhost/api/asks${query}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveSession).mockResolvedValue({
    id,
    name: "Maya",
    email: "maya@rigour.example",
    workspaceId: "test-workspace",
    role: "member",
    emailVerifiedAt: null,
  });
});

describe("Ask endpoints", () => {
  it("rejects all unauthenticated methods", async () => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    const responses = await Promise.all([
      GET(request()),
      POST(request("POST", fields)),
      PATCH(request("PATCH", { status: "Done" }), context),
      DELETE(request("DELETE"), context),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 401,
    ]);
    for (const action of [
      store.listAsks,
      store.createAsk,
      store.updateAsk,
      store.deleteAsk,
    ])
      expect(action).not.toHaveBeenCalled();
  });

  it("lists scoped and filtered asks, including no matches, and rejects invalid filters", async () => {
    vi.mocked(store.listAsks)
      .mockResolvedValueOnce([ask])
      .mockResolvedValueOnce([]);
    const response = await GET(
      request(
        "GET",
        undefined,
        `?accountId=${accountId}&useCaseId=${useCaseId}&kind=Blocker&status=Blocked&waitingOn=Customer`,
      ),
    );
    expect(await response.json()).toMatchObject({ asks: [{ id }] });
    expect(store.listAsks).toHaveBeenCalledWith({
      accountId,
      useCaseId,
      kind: "Blocker",
      status: "Blocked",
      waitingOn: "Customer",
    });
    expect(await (await GET(request())).json()).toEqual({ asks: [] });
    expect(
      (await GET(request("GET", undefined, "?waitingOn=Other"))).status,
    ).toBe(400);
    expect((await GET(request("GET", undefined, "?useCaseId=no"))).status).toBe(
      400,
    );
    expect(store.listAsks).toHaveBeenCalledTimes(2);
  });

  it("creates a valid ask and distinguishes invalid details from missing accounts", async () => {
    vi.mocked(store.createAsk).mockResolvedValueOnce(ask);
    expect((await POST(request("POST", fields))).status).toBe(201);
    expect(store.createAsk).toHaveBeenCalledWith({
      ...fields,
      tags: [],
      description: null,
      externalUrl: null,
    });
    expect((await POST(request("POST", {}))).status).toBe(400);
    expect((await POST(request("POST", fields))).status).toBe(404);
    vi.mocked(store.createAsk).mockRejectedValueOnce(
      new store.InvalidAskUseCase(),
    );
    expect((await POST(request("POST", fields))).status).toBe(400);
    vi.mocked(store.createAsk).mockRejectedValueOnce(
      new Error("private database error"),
    );
    const failure = await POST(request("POST", fields));
    expect(failure.status).toBe(503);
    expect(await failure.text()).not.toContain("private database error");
  });

  it("accepts a changed-only resolution and rejects invalid or cross-account updates", async () => {
    vi.mocked(store.updateAsk).mockResolvedValueOnce({
      ...ask,
      status: "Done",
    });
    const patch = (body: unknown) => PATCH(request("PATCH", body), context);
    expect(await (await patch({ status: "Done" })).json()).toMatchObject({
      ask: { status: "Done" },
    });
    expect(store.updateAsk).toHaveBeenCalledWith(id, { status: "Done" });
    expect((await patch({})).status).toBe(400);
    expect((await patch({ accountId })).status).toBe(400);
    expect((await patch({ useCaseId: null })).status).toBe(404);
    vi.mocked(store.updateAsk).mockRejectedValueOnce(
      new store.InvalidAskUseCase(),
    );
    expect((await patch({ useCaseId })).status).toBe(400);
  });

  it("deletes a valid ask and returns 404 for a missing ask or 400 for an invalid ID", async () => {
    vi.mocked(store.deleteAsk)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    expect((await DELETE(request("DELETE"), context)).status).toBe(204);
    expect((await DELETE(request("DELETE"), context)).status).toBe(404);
    expect(
      (
        await DELETE(request("DELETE"), {
          params: Promise.resolve({ id: "bad" }),
        })
      ).status,
    ).toBe(400);
    expect(store.deleteAsk).toHaveBeenCalledTimes(2);
  });
});

describe("Ask fields", () => {
  it("preserves Markdown indentation and validates tags", () => {
    const markdown = "    Code block\n\n**Next step**";
    expect(
      parseAskFields({
        description: markdown,
        tags: [" priority ", "priority", "API"],
      }),
    ).toEqual({
      description: markdown,
      tags: ["priority", "API"],
    });
    expect(
      parseAskFields({ description: " ", externalUrl: "", tags: [] }),
    ).toEqual({ description: null, externalUrl: null, tags: [] });
    for (const tags of [
      "one,two",
      [1],
      [" "],
      Array(21).fill("tag"),
      ["x".repeat(41)],
    ]) {
      expect(() => parseAskFields({ tags })).toThrow();
    }
  });

  it("enforces URL length after normalization and rejects non-web URLs", () => {
    const origin = "https://example.com/";
    const url = origin + "x".repeat(2048 - origin.length - 6) + "é";
    expect(parseAskFields({ externalUrl: url }).externalUrl).toHaveLength(2048);
    expect(() => parseAskFields({ externalUrl: url + "x" })).toThrow(
      "after normalization",
    );
    expect(() =>
      parseAskFields({ externalUrl: "javascript:alert(1)" }),
    ).toThrow("HTTP or HTTPS");
  });

  it("does not PATCH unchanged Markdown, tags, or optional fields", () => {
    const form = new FormData();
    form.set("title", ask.title);
    form.set("description", "    First line\nSecond line");
    form.set("tags", "abc, def");
    form.set("externalUrl", "");
    const initial = {
      ...ask,
      description: "    First line\r\nSecond line",
      tags: ["abc", "def"],
    };
    expect(askFormFields(form, initial)).toEqual({});
    form.set("tags", "");
    form.set("status", "Done");
    expect(askFormFields(form, initial)).toEqual({ tags: [], status: "Done" });
  });
});

describe("Ask status sync", () => {
  const linked = {
    ...ask,
    status: "Done",
    externalUrl: "https://github.com/acme/app/pull/1",
  } as const;

  it("pushes only real status changes to linked trackers", async () => {
    const defer = vi.fn();
    vi.mocked(store.updateAsk).mockResolvedValue(linked);
    vi.mocked(store.getAskStatus)
      .mockResolvedValueOnce("Open")
      .mockResolvedValueOnce("Done");
    for (let attempt = 0; attempt < 2; attempt++)
      await patchAsk(request("PATCH", { status: "Done" }), context, defer);
    await patchAsk(request("PATCH", { title: "Renamed" }), context, defer);
    expect(defer).toHaveBeenCalledTimes(1);
  });
});
