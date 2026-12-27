export const cardKinds = [
  "scope",
  "deployment",
  "compliance",
  "environment",
  "ask",
  "decision",
] as const;

export type Card = {
  /** Stable while the card says the same thing about the same record. */
  id: string;
  kind: (typeof cardKinds)[number];
  title: string;
  body: string;
  /** On scope warnings: the body to post to `/api/asks` to queue one. */
  ask?: Record<string, string | string[] | null>;
};
