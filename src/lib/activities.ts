import type { Activity } from "@/db/schema";

export const activityKinds = [
  "Call",
  "Slack Decision",
  "Milestone",
  "Note",
  "Follow-up",
] as const satisfies readonly Activity["kind"][];

export type ActivityCreate = Pick<Activity, "accountId" | "kind" | "summary"> &
  Partial<Pick<Activity, "deploymentId" | "askId" | "occurredAt" | "dueAt">>;
export type ActivityChanges = Partial<
  Pick<Activity, "summary" | "dueAt"> & { completed: boolean }
>;
export type ActivityFilters = {
  accountId?: string;
  deploymentId?: string;
  kind?: Activity["kind"];
  openFollowups?: boolean;
};
