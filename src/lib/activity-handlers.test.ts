import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "@/app/api/activities/[id]/route";
import { GET, POST } from "@/app/api/activities/route";
import * as store from "./activity-store";
import {
  parseActivityChanges,
  parseActivityCreate,
} from "./activity-validation";
import { resolveSession } from "./session";

vi.mock("./activity-store");
vi.mock("./session");

const accountId = "7269676f-7572-4000-8000-000000000102";
const useCaseId = "7269676f-7572-4000-8000-000000000203";
const authorId = "7269676f-7572-4000-8000-000000000001";
const id = "7269676f-7572-4000-8000-000000000501";
const context = { params: Promise.resolve({ id }) };
const input = {
  accountId,
  useCaseId,
  kind: "Follow-up",
  summary: "Check the **runbook**.",
} as const;
const date = new Date("2026-01-20T12:00:00.000Z");
const activity = {
  ...input,
  id,
  workspaceId: "workspace-1",
  authorId,
  askId: null,
  occurredAt: date,
  createdAt: date,
  dueAt: null,
  completedAt: null,
};

function request(method = "GET", body?: unknown, query = "") {
  return new NextRequest(`http://localhost/api/activities${query}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveSession).mockResolvedValue({
    id: authorId,
    name: "Maya",
    email: "maya@rigour.example",
    workspaceId: "test-workspace",
    role: "member",
    emailVerifiedAt: null,
  });
});

describe("Activities API", () => {
  it("requires authentication for every method", async () => {
    vi.mocked(resolveSession).mockResolvedValue(null);
    const responses = await Promise.all([
      GET(request()),
      POST(request("POST", input)),
      PATCH(request("PATCH", { completed: true }), context),
      DELETE(request("DELETE"), context),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401, 401]);
    for (const query of [
      store.listActivities,
      store.createActivity,
      store.updateActivity,
      store.deleteActivity,
    ])
      expect(query).not.toHaveBeenCalled();
  });

  it("lists activity with linked records and accepts open follow-up filters", async () => {
    vi.mocked(store.listActivities)
      .mockResolvedValueOnce([
        {
          ...activity,
          author: { name: "Maya" },
          useCase: { id: useCaseId, title: "Dispatch" },
          ask: null,
        },
      ])
      .mockResolvedValueOnce([]);
    const filtered = await GET(
      request(
        "GET",
        undefined,
        `?accountId=${accountId}&useCaseId=${useCaseId}&kind=Follow-up&openFollowups=true`,
      ),
    );
    expect(await filtered.json()).toMatchObject({
      activities: [
        { id, author: { name: "Maya" }, useCase: { title: "Dispatch" } },
      ],
    });
    expect(store.listActivities).toHaveBeenCalledWith({
      accountId,
      useCaseId,
      kind: "Follow-up",
      openFollowups: true,
    });
    expect(await (await GET(request())).json()).toEqual({ activities: [] });
    expect(
      (await GET(request("GET", undefined, "?openFollowups=yes"))).status,
    ).toBe(400);
    expect((await GET(request("GET", undefined, "?kind=Other"))).status).toBe(
      400,
    );
    expect(store.listActivities).toHaveBeenCalledTimes(2);
  });

  it("creates an activity with the session author and rejects invalid or missing scope", async () => {
    vi.mocked(store.createActivity).mockResolvedValueOnce(activity);
    expect((await POST(request("POST", input))).status).toBe(201);
    expect(store.createActivity).toHaveBeenCalledWith(
      expect.objectContaining(input),
      authorId,
    );
    expect((await POST(request("POST", { ...input, authorId }))).status).toBe(
      400,
    );
    expect((await POST(request("POST", input))).status).toBe(404);
    vi.mocked(store.createActivity).mockRejectedValueOnce(
      new store.InvalidActivity("Invalid use case."),
    );
    expect((await POST(request("POST", input))).status).toBe(400);
    vi.mocked(store.createActivity).mockRejectedValueOnce(
      new Error("private database error"),
    );
    const failed = await POST(request("POST", input));
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("private database error");
  });

  it("passes changed fields only and supports completion and reopening", async () => {
    vi.mocked(store.updateActivity)
      .mockResolvedValueOnce({ ...activity, completedAt: date })
      .mockResolvedValueOnce(activity);
    const update = (fields: unknown) =>
      PATCH(request("PATCH", fields), context);
    expect(await (await update({ completed: true })).json()).toMatchObject({
      activity: { completedAt: date.toISOString() },
    });
    expect(store.updateActivity).toHaveBeenNthCalledWith(1, id, {
      completed: true,
    });
    expect(
      await (await update({ completed: false, dueAt: null })).json(),
    ).toMatchObject({ activity: { completedAt: null } });
    expect(store.updateActivity).toHaveBeenNthCalledWith(2, id, {
      completed: false,
      dueAt: null,
    });
    expect((await update({ completed: "false" })).status).toBe(400);
    expect((await update({})).status).toBe(400);
    expect((await update({ summary: "New summary" })).status).toBe(404);
  });

  it("deletes an activity and distinguishes invalid IDs and missing records", async () => {
    vi.mocked(store.deleteActivity)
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
    expect(store.deleteActivity).toHaveBeenCalledTimes(2);
  });
});

describe("activity validation", () => {
  it("preserves Markdown and accepts an explicit timestamp and calendar due date", () => {
    expect(
      parseActivityCreate({
        ...input,
        summary: "    Code",
        occurredAt: "2026-01-20T14:00:00+02:00",
        dueAt: "2028-02-29",
      }),
    ).toMatchObject({
      summary: "    Code",
      occurredAt: date,
      dueAt: new Date("2028-02-29T23:59:59.999Z"),
    });
    expect(parseActivityChanges({ summary: "Updated", dueAt: null })).toEqual({
      summary: "Updated",
      dueAt: null,
    });
  });

  it("rejects invalid dates, enum, and payloads", () => {
    for (const change of [
      { dueAt: "2027-02-29" },
      { occurredAt: "2028-02-30T00:00:00Z" },
      { occurredAt: "2028-02-29" },
      { kind: "Note", dueAt: "2028-02-29" },
      { kind: "Unsupported" },
      { summary: " " },
      { askId: "bad" },
    ])
      expect(() => parseActivityCreate({ ...input, ...change })).toThrow();
  });
});
