import { readJson, type Transport } from "../integration-adapter";
import { type TrackerAdapter, parseLink, validDate } from "./adapter";
import { matchesSignature } from "./signature";

export type GitHubPullRequestPayload = {
  action: string;
  pull_request: {
    number: number;
    title: string;
    html_url: string;
    merged: boolean;
    merged_at: string | null;
  };
  repository: { full_name: string };
};

function parseItem(url: string) {
  const [owner, repo, kind, number] = parseLink(url, "github.com") ?? [];
  return (kind === "pull" || kind === "issues") && /^\d+$/.test(number ?? "")
    ? { repository: `${owner}/${repo}`, number }
    : null;
}

function linkKey(url: string) {
  const item = parseItem(url);
  return item ? `${item.repository}#${item.number}`.toLowerCase() : null;
}

export function createGitHubAdapter(transport: Transport): TrackerAdapter {
  return {
    provider: "github",
    linkKey,
    verifyWebhook(headers, body, secret) {
      const signature = headers.get("x-hub-signature-256");
      return (
        Boolean(signature?.startsWith("sha256=")) &&
        matchesSignature(signature!.slice("sha256=".length), body, secret)
      );
    },
    completedItem(headers, payload) {
      const event = payload as GitHubPullRequestPayload | null;
      if (
        headers.get("x-github-event") !== "pull_request" ||
        event?.action !== "closed" ||
        !event.pull_request?.merged
      )
        return null;
      const { number, title, html_url, merged_at } = event.pull_request;
      const key = linkKey(html_url);
      return key
        ? {
            key,
            summary: `GitHub ${event.repository.full_name}#${number} merged: ${title}\n${html_url}`,
            completedAt: validDate(merged_at),
          }
        : null;
    },
    // A comment never closes or merges anything, and omits customer details
    // because the repository may be public.
    async pushStatus(url, status) {
      const item = parseItem(url);
      if (!item) return;
      const { fetch, token } = transport(url);
      await readJson(
        await fetch(
          `https://api.github.com/repos/${item.repository}/issues/${item.number}/comments`,
          {
            method: "POST",
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "X-GitHub-Api-Version": "2022-11-28",
            },
            body: JSON.stringify({
              body: `The linked Rigour ask is now **${status}**.`,
            }),
            signal: AbortSignal.timeout(10_000),
          },
        ),
      );
    },
  };
}
