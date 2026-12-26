import {
  healthValues,
  isUuid,
  tierValues,
  type AccountFields,
  type AccountFilters,
} from "./accounts";

function member<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return typeof value === "string" && values.some((item) => item === value);
}

export function parseAccountFilters(params: URLSearchParams): AccountFilters {
  const health = params.get("health");
  const tier = params.get("tier");
  const owner = params.get("owner");
  const q = params.get("q")?.trim();
  if (health && !member(health, healthValues))
    throw new Error("Choose a valid health.");
  if (tier && !member(tier, tierValues))
    throw new Error("Choose a valid tier.");
  if (owner && !isUuid(owner)) throw new Error("Choose a valid FDE owner.");
  if (q && q.length > 200)
    throw new Error("Search must be at most 200 characters.");
  return {
    health: member(health, healthValues) ? health : undefined,
    tier: member(tier, tierValues) ? tier : undefined,
    owner: owner || undefined,
    q: q || undefined,
  };
}

function text(
  value: unknown,
  label: string,
  max: number,
  preserveWhitespace = false,
) {
  if (
    typeof value !== "string" ||
    (preserveWhitespace ? value.length : value.trim().length) > max ||
    value.includes("\0")
  )
    throw new Error(`${label} must be text of at most ${max} characters.`);
  return preserveWhitespace ? value : value.trim();
}

function optionalText(value: unknown, label: string, max: number) {
  return value === null ? null : text(value, label, max) || null;
}

function optionalUrl(value: unknown, label: string) {
  const maxLength = 2048;
  const raw = optionalText(value, label, maxLength);
  if (!raw) return null;
  const url = URL.parse(raw);
  if (
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      `${label} must be an HTTP or HTTPS link without credentials.`,
    );
  }
  if (url.href.length > maxLength) {
    throw new Error(
      `${label} must be at most ${maxLength} characters after normalization.`,
    );
  }
  return url.href;
}

export function parseAccountFields(input: unknown): Partial<AccountFields> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Provide an account object.");
  }
  const fields: Partial<AccountFields> = {};
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case "name":
        fields.name = text(value, "Name", 120);
        if (!fields.name) throw new Error("Enter an account name.");
        break;
      case "domain": {
        const domain =
          optionalText(value, "Domain", 253)?.toLowerCase() ?? null;
        if (
          domain &&
          !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
            domain,
          )
        ) {
          throw new Error(
            "Enter a domain such as example.com, without a scheme or path.",
          );
        }
        fields.domain = domain;
        break;
      }
      case "industry":
        fields.industry = optionalText(value, "Industry", 120);
        break;
      case "tier":
        if (!member(value, tierValues)) throw new Error("Choose a valid tier.");
        fields.tier = value;
        break;
      case "health":
        if (!member(value, healthValues))
          throw new Error("Choose a valid health.");
        fields.health = value;
        break;
      case "arr":
        if (
          value !== null &&
          (typeof value !== "number" ||
            !Number.isInteger(value) ||
            value < 0 ||
            value > 2147483647)
        ) {
          throw new Error(
            "ARR must be a whole dollar amount from 0 to 2,147,483,647.",
          );
        }
        fields.arr = value;
        break;
      case "fdeOwnerId":
        if (typeof value !== "string" || !isUuid(value))
          throw new Error("Choose a valid FDE owner.");
        fields.fdeOwnerId = value;
        break;
      case "partnerOwner":
        fields.partnerOwner = optionalText(value, "Partner owner", 120);
        break;
      case "slackChannelUrl":
        fields.slackChannelUrl = optionalUrl(value, "Slack channel");
        break;
      case "docsUrl":
        fields.docsUrl = optionalUrl(value, "Documentation");
        break;
      case "environmentNotes":
        fields.environmentNotes =
          value === null || (typeof value === "string" && value.trim() === "")
            ? null
            : text(value, "Environment notes", 8000, true);
        break;
      default:
        throw new Error("Unsupported account field.");
    }
  }
  return fields;
}
