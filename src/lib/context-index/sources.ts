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
