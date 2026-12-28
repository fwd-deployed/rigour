import { githubApp, repoAccess } from "../github-app";
import type { Transport } from "../integration-adapter";
import { createGitHubDocsAdapter, createMarkdownAdapter } from "./adapters";
import { mockGitHubDocs, mockMarkdown } from "./mock";
import { publicFetch } from "./public-fetch";

export function contextIndexMode() {
  return process.env.CONTEXT_INDEX_MODE === "live" ? "live" : "mock";
}

const liveGitHub: Transport = () => ({
  fetch,
  token: process.env.GITHUB_TOKEN ?? "",
});

const liveMarkdown: Transport = () => ({
  fetch: (input) => publicFetch(input),
  token: "",
});

export function contextAdapters() {
  const live = contextIndexMode() === "live";
  return {
    github: createGitHubDocsAdapter(live ? liveGitHub : mockGitHubDocs),
    markdown: createMarkdownAdapter(live ? liveMarkdown : mockMarkdown),
  };
}

export class RepoNotInstalledError extends Error {
  constructor(repo: string) {
    super(`The GitHub App is not installed on ${repo}.`);
  }
}

/**
 * The adapter for one repository. With a GitHub App, only repositories that the
 * workspace installed it on can be read, through `connectionId`.
 */
export async function githubDocs(workspaceId: string, repo: string) {
  const app = contextIndexMode() === "live" ? await githubApp() : null;
  if (!app) return { adapter: contextAdapters().github, connectionId: null };
  const access = await repoAccess(app, workspaceId, repo, "read");
  if (!access) throw new RepoNotInstalledError(repo);
  return {
    adapter: createGitHubDocsAdapter(() => ({ fetch, token: access.token })),
    connectionId: access.connectionId,
  };
}
