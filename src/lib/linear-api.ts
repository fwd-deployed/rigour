import { readJson } from "./integration-adapter";

export function linearApiUrl(path: string) {
  return new URL(
    path,
    process.env.LINEAR_API_BASE_URL || "https://api.linear.app",
  );
}

export async function exchangeLinearToken(params: Record<string, string>) {
  const result = await readJson(
    await fetch(linearApiUrl("/oauth/token"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10_000),
    }),
  );
  if (typeof result?.access_token !== "string" || !result.access_token)
    throw new Error("Linear did not return an access token.");
  return result as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string | string[];
  };
}
