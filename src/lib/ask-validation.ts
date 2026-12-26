import { accountLinkOut, isUuid } from "./accounts";
import {
  askKinds,
  askPriorities,
  askStatuses,
  askWaitingOnOptions,
  type AskFields,
  type AskFilters,
} from "./asks";

function uuid(value: unknown, label: string) {
  if (typeof value !== "string" || !isUuid(value))
    throw new Error(`Choose a valid ${label}.`);
  return value;
}

function member<T extends string>(
  value: unknown,
  options: readonly T[],
  label: string,
) {
  const option = options.find((option) => option === value);
  if (!option) throw new Error(`Choose a valid ${label}.`);
  return option;
}

function optionalText(
  value: unknown,
  label: string,
  max: number,
  preserveWhitespace = false,
) {
  if (value === null) return null;
  if (typeof value !== "string" || value.includes("\0"))
    throw new Error(`${label} must be text.`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  const text = preserveWhitespace ? value : trimmed;
  if (text.length > max)
    throw new Error(`${label} must be at most ${max} characters.`);
  return text;
}

export function parseAskFilters(params: URLSearchParams): AskFilters {
  const account = params.get("accountId");
  const deployment = params.get("deploymentId");
  const kind = params.get("kind");
  const status = params.get("status");
  const waitingOn = params.get("waitingOn");
  return {
    accountId: account ? uuid(account, "account") : undefined,
    deploymentId: deployment ? uuid(deployment, "deployment") : undefined,
    kind: kind ? member(kind, askKinds, "kind") : undefined,
    status: status ? member(status, askStatuses, "status") : undefined,
    waitingOn: waitingOn
      ? member(waitingOn, askWaitingOnOptions, "waiting-on value")
      : undefined,
  };
}

export function parseAskFields(input: unknown): Partial<AskFields> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Provide an ask object.");
  const fields: Partial<AskFields> = {};
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case "accountId":
        fields.accountId = uuid(value, "account");
        break;
      case "deploymentId":
        fields.deploymentId =
          value === null || value === "" ? null : uuid(value, "deployment");
        break;
      case "title": {
        const title = optionalText(value, "Title", 120);
        if (!title) throw new Error("Enter an ask title.");
        fields.title = title;
        break;
      }
      case "description":
        fields.description = optionalText(value, "Description", 20000, true);
        break;
      case "kind":
        fields.kind = member(value, askKinds, "kind");
        break;
      case "status":
        fields.status = member(value, askStatuses, "status");
        break;
      case "waitingOn":
        fields.waitingOn = member(
          value,
          askWaitingOnOptions,
          "waiting-on value",
        );
        break;
      case "priority":
        fields.priority = member(value, askPriorities, "priority");
        break;
      case "externalUrl": {
        const raw = optionalText(value, "External URL", 2048);
        const url = raw && accountLinkOut(raw);
        if (raw && !url)
          throw new Error(
            "External URL must be an HTTP or HTTPS link without credentials.",
          );
        if (url && url.length > 2048)
          throw new Error(
            "External URL must be at most 2048 characters after normalization.",
          );
        fields.externalUrl = url;
        break;
      }
      case "tags": {
        if (!Array.isArray(value) || value.length > 20)
          throw new Error("Provide up to 20 tags as a string array.");
        fields.tags = [
          ...new Set(
            value.map((tag: unknown) => {
              const text = optionalText(tag, "Tag", 40);
              if (!text) throw new Error("Tags must not be empty.");
              return text;
            }),
          ),
        ];
        break;
      }
      default:
        throw new Error(`Unknown ask field: ${key}.`);
    }
  }
  return fields;
}
