import { isUuid } from "./accounts";
import {
  activityKinds,
  type ActivityChanges,
  type ActivityCreate,
  type ActivityFilters,
} from "./activities";

function id(value: unknown, label: string) {
  if (typeof value !== "string" || !isUuid(value))
    throw new Error(`Choose a valid ${label}.`);
  return value;
}

function kind(value: unknown) {
  const option = activityKinds.find((option) => option === value);
  if (!option) throw new Error("Choose a valid activity kind.");
  return option;
}

function timestamp(value: unknown, label: string, dateOnly = false) {
  const invalid = () => new Error(`Enter a valid ${label}.`);
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}/.test(value) ||
    value.startsWith("0000")
  )
    throw invalid();
  const date = new Date(value.slice(0, 10) + "T00:00:00Z");
  if (
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== value.slice(0, 10)
  )
    throw invalid();
  if (dateOnly && value.length === 10) {
    date.setUTCHours(23, 59, 59, 999);
    return date;
  }
  if (
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    throw invalid();
  const instant = new Date(value);
  if (!Number.isFinite(+instant)) throw invalid();
  return instant;
}

function dueAt(value: unknown) {
  return value === null ? null : timestamp(value, "due date", true);
}

function summary(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.includes("\0") ||
    value.length > 20000
  )
    throw new Error("Enter an activity summary of at most 20,000 characters.");
  return value;
}

function record(
  input: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Provide an activity object.");
  const extra = Object.keys(input).find((key) => !keys.includes(key));
  if (extra) throw new Error(`Unknown activity field: ${extra}.`);
  return input as Record<string, unknown>;
}

export function parseActivityFilters(params: URLSearchParams): ActivityFilters {
  const accountId = params.get("accountId");
  const deploymentId = params.get("deploymentId");
  const rawKind = params.get("kind");
  const open = params.get("openFollowups");
  if (open !== null && open !== "true" && open !== "false")
    throw new Error("openFollowups must be true or false.");
  return {
    accountId: accountId ? id(accountId, "account") : undefined,
    deploymentId: deploymentId ? id(deploymentId, "deployment") : undefined,
    kind: rawKind ? kind(rawKind) : undefined,
    openFollowups: open === "true",
  };
}

export function parseActivityCreate(input: unknown): ActivityCreate {
  const fields = record(input, [
    "accountId",
    "deploymentId",
    "askId",
    "kind",
    "summary",
    "occurredAt",
    "dueAt",
  ]);
  const activityKind = kind(fields.kind);
  const due = fields.dueAt === undefined ? undefined : dueAt(fields.dueAt);
  if (due && activityKind !== "Follow-up")
    throw new Error("Only follow-ups can have a due date.");
  return {
    accountId: id(fields.accountId, "account"),
    deploymentId:
      fields.deploymentId == null
        ? null
        : id(fields.deploymentId, "deployment"),
    askId: fields.askId == null ? null : id(fields.askId, "ask"),
    kind: activityKind,
    summary: summary(fields.summary),
    occurredAt:
      fields.occurredAt === undefined
        ? undefined
        : timestamp(fields.occurredAt, "activity time"),
    dueAt: due,
  };
}

export function parseActivityChanges(input: unknown): ActivityChanges {
  const fields = record(input, ["summary", "dueAt", "completed"]);
  if (!Object.keys(fields).length)
    throw new Error("Provide an activity field to update.");
  const changes: ActivityChanges = {};
  if ("summary" in fields) changes.summary = summary(fields.summary);
  if ("dueAt" in fields) changes.dueAt = dueAt(fields.dueAt);
  if ("completed" in fields) {
    if (typeof fields.completed !== "boolean")
      throw new Error("completed must be true or false.");
    changes.completed = fields.completed;
  }
  return changes;
}
