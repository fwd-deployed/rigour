export function baseUrl(value: string | undefined, fallback: string) {
  return (value || fallback).replace(/\/$/, "");
}

export async function postJson<T>(
  url: string,
  body: object,
  headers: Record<string, string> = {},
  timeout = 60_000,
) {
  const response = await fetch(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  return (await response.json()) as T;
}
