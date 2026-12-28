import type { AskFields } from "../asks";
import type { IntegrationAdapter } from "../integration-adapter";

export type CompletedItem = {
  key: string;
  summary: string;
  completedAt: Date;
  actorEmail?: string;
  externalAccountId?: string;
};

export interface TrackerAdapter extends IntegrationAdapter<
  "linear" | "github"
> {
  /** Identifies the tracker item an ask links to, or null for other URLs. */
  linkKey(url: string): string | null;
  verifyWebhook(headers: Headers, body: string, secret: string): boolean;
  completedItem(headers: Headers, payload: unknown): CompletedItem | null;
  pushStatus(url: string, status: AskFields["status"]): Promise<void>;
}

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
