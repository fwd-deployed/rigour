import type { AskFields } from "../asks";
import type { Transport } from "../integration-adapter";
import type { TrackerAdapter } from "./adapter";
import { createGitHubAdapter } from "./github";
import { createLinearAdapter } from "./linear";
import { mockGitHub, mockLinear } from "./mock";

export const trackerWebhookSecrets = {
  linear: "LINEAR_WEBHOOK_SECRET",
  github: "GITHUB_WEBHOOK_SECRET",
} as const;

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
): TrackerAdapter {
  const isLive = trackerMode() === "live";
  return provider === "linear"
    ? createLinearAdapter(isLive ? live("LINEAR_API_KEY") : mockLinear)
    : createGitHubAdapter(isLive ? live("GITHUB_TOKEN") : mockGitHub);
}

export async function pushAskStatus(url: string, status: AskFields["status"]) {
  for (const provider of ["linear", "github"] as const) {
    const adapter = trackerAdapter(provider);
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
