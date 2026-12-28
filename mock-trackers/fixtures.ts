import { randomUUID } from "node:crypto";
import type { GitHubPullRequestPayload } from "../src/lib/trackers/github";
import type { LinearIssuePayload } from "../src/lib/trackers/linear";
import { sign } from "../src/lib/trackers/signature";

export function linearDone(
  url: string,
  title = "Mock issue",
  organizationId?: string,
) {
  const identifier = new URL(url).pathname.split("/")[3].toUpperCase();
  const now = new Date().toISOString();
  const payload = {
    action: "update" as const,
    type: "Issue",
    createdAt: now,
    actor: {
      id: randomUUID(),
      type: "user",
      name: "Mock Linear user",
      email: "linear.user@example.com",
    },
    data: {
      id: randomUUID(),
      identifier,
      title,
      url,
      completedAt: now,
      stateId: "mock-state-completed",
      state: { id: "mock-state-completed", type: "completed", name: "Done" },
    },
    updatedFrom: { stateId: "mock-state-started", updatedAt: now },
    url,
    organizationId,
    webhookTimestamp: Date.now(),
    webhookId: randomUUID(),
  };
  return payload satisfies LinearIssuePayload;
}

export function githubMerged(url: string, title = "Mock pull request") {
  const [owner, repo, , number] = new URL(url).pathname.slice(1).split("/");
  const now = new Date().toISOString();
  const payload = {
    action: "closed",
    number: Number(number),
    pull_request: {
      number: Number(number),
      state: "closed",
      title,
      html_url: `https://github.com/${owner}/${repo}/pull/${number}`,
      merged: true,
      merged_at: now,
    },
    repository: { full_name: `${owner}/${repo}` },
    sender: { login: "mock-user", type: "User" },
  };
  return payload satisfies GitHubPullRequestPayload;
}

export function linearRequest(payload: object, secret: string) {
  const body = JSON.stringify(payload);
  return {
    path: "/api/linear/webhook",
    body,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Linear-Delivery": randomUUID(),
      "Linear-Event": "Issue",
      "Linear-Signature": sign(body, secret),
    },
  };
}

export function githubRequest(payload: object, secret: string) {
  const body = JSON.stringify(payload);
  return {
    path: "/api/github/webhook",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-GitHub-Delivery": randomUUID(),
      "X-GitHub-Event": "pull_request",
      "X-Hub-Signature-256": `sha256=${sign(body, secret)}`,
    },
  };
}
