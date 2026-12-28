import { runDetached } from "@/db/workspaces";
import type { AskFields } from "../asks";
import { repoKey } from "../context-index/adapters";
import { githubApp, repoAccess } from "../github-app";
import type { Transport } from "../integration-adapter";
import { listLinearConnections } from "../linear-store";
import { getValidAccessToken } from "../token-refresh";
import type { TrackerAdapter } from "./adapter";
import { createGitHubAdapter } from "./github";
import { createLinearAdapter } from "./linear";
import { mockGitHub, mockLinear } from "./mock";

export function trackerMode() {
  return process.env.TRACKER_SYNC_MODE === "live" ? "live" : "mock";
}

function live(variable: string): Transport {
  return () => {
    const token = process.env[variable];
    if (!token) throw new Error(`Set ${variable} to push status updates.`);
    return { fetch, token };
  };
}

export function trackerAdapter(
  provider: TrackerAdapter["provider"],
  workspaceId?: string,
): TrackerAdapter {
  const isLive = trackerMode() === "live";
  return provider === "linear"
    ? createLinearAdapter(
        isLive
          ? async () => {
              const connections = await listLinearConnections(workspaceId);
              if (!connections.length)
                throw new Error("Connect Linear to push status updates.");
              return connections.map(({ id, workspaceId }) => async () => {
                const token = await getValidAccessToken(workspaceId, id);
                return token ? { fetch, token } : undefined;
              });
            }
          : mockLinear,
      )
    : createGitHubAdapter(isLive ? live("GITHUB_TOKEN") : mockGitHub);
}

// With a GitHub App, writes reach only repositories that the ask's workspace
// installed it on. Null when the repository is not one of them.
async function writeAdapter(
  provider: TrackerAdapter["provider"],
  key: string,
  workspaceId?: string,
) {
  const app =
    provider === "github" && trackerMode() === "live"
      ? await githubApp()
      : null;
  if (!app) return trackerAdapter(provider, workspaceId);
  const repo = repoKey(`https://github.com/${key.split("#")[0]}`);
  const access =
    repo && workspaceId
      ? await runDetached(() => repoAccess(app, workspaceId, repo, "write"))
      : null;
  return access
    ? createGitHubAdapter(() => ({ fetch, token: access.token }))
    : null;
}

export async function pushAskStatus(
  url: string,
  status: AskFields["status"],
  workspaceId?: string,
) {
  for (const provider of ["linear", "github"] as const) {
    const key = trackerAdapter(provider).linkKey(url);
    if (!key) continue;
    try {
      const adapter = await writeAdapter(provider, key, workspaceId);
      if (adapter) await adapter.pushStatus(url, status);
      else
        console.warn(
          `${provider} status update skipped: the GitHub App is not installed on that repository.`,
        );
    } catch (cause) {
      console.error(
        `${provider} status update failed.`,
        cause instanceof Error ? cause.message : "",
      );
    }
  }
}
