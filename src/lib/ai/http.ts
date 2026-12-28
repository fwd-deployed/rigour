import { isHostedMode } from "../deployment-mode";

export class AiSecurityError extends Error {}
export class AiQuotaError extends Error {}

export const officialEndpoints = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
} as const;

const hostedAllowedHosts = new Set(["api.anthropic.com", "api.openai.com"]);

export function parseAiUrl(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AiSecurityError("Invalid AI base URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new AiSecurityError("AI base URL must use http or https.");
  if (parsed.search !== "" || parsed.hash !== "")
    throw new AiSecurityError(
      "AI base URL must not include a query string or fragment.",
    );
  return parsed;
}

export function assertAllowedAiUrl(url: string) {
  const parsed = parseAiUrl(url);
  if (!isHostedMode()) return parsed;
  if (
    parsed.protocol !== "https:" ||
    !hostedAllowedHosts.has(parsed.hostname) ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    throw new AiSecurityError(
      "Custom AI base URLs are blocked in hosted mode.",
    );
  }
  return parsed;
}

export function baseUrl(value: string | undefined, fallback: string) {
  const normalizedFallback = fallback.replace(/\/$/, "");
  const trimmed = value?.trim();
  const resolved = (trimmed || normalizedFallback).replace(/\/$/, "");
  if (isHostedMode()) {
    if (trimmed && resolved !== normalizedFallback) {
      throw new AiSecurityError(
        "Custom AI base URLs are blocked in hosted mode.",
      );
    }
    assertAllowedAiUrl(resolved);
  }
  return resolved;
}

export async function postJson<T>(
  url: string,
  body: object,
  headers: Record<string, string> = {},
  timeout = 60_000,
) {
  assertAllowedAiUrl(url);
  const response = await fetch(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: isHostedMode() ? "error" : "follow",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  return (await response.json()) as T;
}
