import { afterEach, describe, expect, it, vi } from "vitest";
import {
  githubMerged,
  githubRequest,
  linearDone,
  linearRequest,
} from "../../mock-trackers/fixtures";
import { pushAskStatus, trackerAdapter } from "./trackers";
import { createGitHubAdapter } from "./trackers/github";
import { createLinearAdapter } from "./trackers/linear";

const issue = "https://linear.app/acme/issue/ENG-12/sso";
const pull = "https://github.com/Acme/App/pull/42";
const linear = trackerAdapter("linear");
const github = trackerAdapter("github");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("tracker links", () => {
  it("normalizes the URLs that identify one item", () => {
    expect(linear.linkKey("https://linear.app/Acme/issue/eng-12")).toBe(
      linear.linkKey(issue),
    );
    expect(github.linkKey(`${pull}/files#diff`)).toBe("acme/app#42");
    for (const url of [
      "https://linear.app.evil.example/acme/issue/ENG-12",
      "http://linear.app/acme/issue/ENG-12",
      pull,
      "not a url",
    ])
      expect(linear.linkKey(url)).toBeNull();
    expect(github.linkKey("https://github.com/acme/app")).toBeNull();
  });
});

describe("tracker webhooks", () => {
  it("verifies GitHub's documented signature example", () => {
    const headers = new Headers({
      "X-Hub-Signature-256":
        "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    });
    const secret = "It's a Secret to Everybody";
    expect(github.verifyWebhook(headers, "Hello, World!", secret)).toBe(true);
    expect(github.verifyWebhook(headers, "Hello, World", secret)).toBe(false);
    expect(github.verifyWebhook(new Headers(), "Hello, World!", secret)).toBe(
      false,
    );
  });

  it("rejects tampered or stale Linear deliveries", () => {
    const { body, headers } = linearRequest(linearDone(issue), "secret");
    const verify = (text: string, secret = "secret") =>
      linear.verifyWebhook(new Headers(headers), text, secret);
    expect(verify(body)).toBe(true);
    expect(verify(body, "other")).toBe(false);
    expect(verify(`${body} `)).toBe(false);
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    expect(verify(body)).toBe(false);
  });

  it("only completes on a transition into a completed Linear state", () => {
    const done = linearDone(issue);
    const item = (payload: object) =>
      linear.completedItem(new Headers(), payload);
    expect(item(done)).toMatchObject({ key: "acme/eng-12" });
    expect(item({ ...done, action: "create" })).toBeNull();
    expect(item({ ...done, type: "Comment" })).toBeNull();
    expect(item({ ...done, updatedFrom: { title: "Old" } })).toBeNull();
    expect(
      item({ ...done, data: { ...done.data, state: { type: "canceled" } } }),
    ).toBeNull();
  });

  it("only completes on a merged pull request", () => {
    const merged = githubMerged(pull);
    const headers = new Headers(githubRequest(merged, "s").headers);
    expect(github.completedItem(headers, merged)).toMatchObject({
      key: "acme/app#42",
    });
    expect(
      github.completedItem(headers, {
        ...merged,
        pull_request: { ...merged.pull_request, merged: false },
      }),
    ).toBeNull();
    expect(
      github.completedItem(headers, { ...merged, action: "edited" }),
    ).toBeNull();
    expect(
      github.completedItem(new Headers({ "X-GitHub-Event": "ping" }), {
        zen: "",
      }),
    ).toBeNull();
  });
});

describe("outbound status updates", () => {
  const states = [
    { id: "later", type: "completed", position: 2 },
    { id: "done", type: "completed", position: 1 },
  ];

  function linearApi(url: string, type = "started") {
    return vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            issue: {
              id: "uuid",
              url,
              state: { type },
              team: { states: { nodes: states } },
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { issueUpdate: { success: true } } }),
      );
  }

  const push = (api: typeof fetch) =>
    createLinearAdapter(() => ({ fetch: api, token: "key" })).pushStatus(
      issue,
      "Done",
    );

  it("moves a Linear issue to the first matching state", async () => {
    const api = linearApi(issue);
    await push(api);
    expect(JSON.parse(String(api.mock.calls[0][1]?.body)).variables).toEqual({
      id: "ENG-12",
    });
    expect(JSON.parse(String(api.mock.calls[1][1]?.body)).variables).toEqual({
      id: "uuid",
      stateId: "done",
    });
  });

  it("leaves matching states and other workspaces alone", async () => {
    for (const api of [
      linearApi(issue, "completed"),
      linearApi("https://linear.app/other/issue/ENG-12"),
    ]) {
      await push(api);
      expect(api).toHaveBeenCalledTimes(1);
    }
  });

  it("comments on GitHub without closing anything", async () => {
    const api = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    await createGitHubAdapter(() => ({ fetch: api, token: "t" })).pushStatus(
      pull,
      "Done",
    );
    expect(api).toHaveBeenCalledExactlyOnceWith(
      "https://api.github.com/repos/Acme/App/issues/42/comments",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("stays offline in mock mode", async () => {
    const network = vi.spyOn(globalThis, "fetch");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await pushAskStatus(issue, "Done");
    await pushAskStatus(pull, "Blocked");
    await pushAskStatus("https://example.com/ticket", "Done");
    expect(log).toHaveBeenCalledTimes(2);
    expect(network).not.toHaveBeenCalled();
  });

  it("logs instead of throwing when live credentials are missing", async () => {
    vi.stubEnv("TRACKER_SYNC_MODE", "live");
    vi.stubEnv("GITHUB_TOKEN", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await pushAskStatus(pull, "Done");
    expect(log).toHaveBeenCalledWith(
      "github status update failed.",
      "Set GITHUB_TOKEN to push status updates.",
    );
  });
});
