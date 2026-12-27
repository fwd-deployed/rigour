import type { AskFields } from "../asks";

export type CompletedItem = {
  key: string;
  summary: string;
  completedAt: Date;
  actorEmail?: string;
};

export interface IntegrationAdapter {
  provider: "linear" | "github";
  /** Identifies the tracker item an ask links to, or null for other URLs. */
  linkKey(url: string): string | null;
  verifyWebhook(headers: Headers, body: string, secret: string): boolean;
  completedItem(headers: Headers, payload: unknown): CompletedItem | null;
  pushStatus(url: string, status: AskFields["status"]): Promise<void>;
}

/** The network seam: mock and live modes differ only in how requests are sent. */
export type Transport = (url: string) => {
  fetch: typeof fetch;
  token: string;
};

export function parseLink(url: string, host: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === host
      ? parsed.pathname.split("/").filter(Boolean)
      : null;
  } catch {
    return null;
  }
}

export function validDate(value: unknown) {
  const date = new Date(typeof value === "string" ? value : "");
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export async function readJson(response: Response) {
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return response.json();
}
