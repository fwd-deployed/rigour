import type { Citation } from "../ai/rag";

export const scopeTypes = ["account", "useCase", "deployment"] as const;
export type AgentScope = { type: (typeof scopeTypes)[number]; id: string };

export type Option = { id: string; name: string };

// A write the agent proposes. Approval posts `body` to the record's own API.
export type Draft = {
  type: "ask" | "activity";
  body: Record<string, string | null>;
  accountName: string | null;
  useCaseTitle: string | null;
  /** Set when the account is unknown and the user has to choose it. */
  accountOptions?: Option[];
};

export type AgentReply = {
  answer: string;
  /** `number` matches the [n] markers in the answer. */
  citations: (Citation & { number: number })[];
  drafts: Draft[];
};
