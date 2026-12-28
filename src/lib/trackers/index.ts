import type { AskFields } from "../asks";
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

export async function pushAskStatus(
  url: string,
  status: AskFields["status"],
  workspaceId?: string,
) {
  for (const provider of ["linear", "github"] as const) {
    const adapter = trackerAdapter(provider, workspaceId);
    if (!adapter.linkKey(url)) continue;
    try {
      await adapter.pushStatus(url, status);
    } catch (cause) {
      console.error(
        `${provider} status update failed.`,
        cause instanceof Error ? cause.message : "",
      );
    }
  }
}
