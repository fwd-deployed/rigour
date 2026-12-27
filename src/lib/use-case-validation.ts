import { accountLinkOut, isUuid } from "./accounts";
import {
  useCaseStages,
  type UseCaseFields,
  type UseCaseFilters,
} from "./use-cases";

function stageValue(value: unknown) {
  const stage = useCaseStages.find((option) => option === value);
  if (!stage) throw new Error("Choose a valid use case stage.");
  return stage;
}

function idValue(value: unknown, label: string) {
  if (typeof value !== "string" || !isUuid(value))
    throw new Error(`Choose a valid ${label}.`);
  return value;
}

export function parseUseCaseFilters(params: URLSearchParams): UseCaseFilters {
  const stage = params.get("stage");
  const accountId = params.get("accountId");
  const owner = params.get("owner");
  const q = params.get("q")?.trim();
  if (q && (q.length > 200 || q.includes("\0")))
    throw new Error("Enter a valid search of at most 200 characters.");
  return {
    stage: stage ? stageValue(stage) : undefined,
    accountId: accountId ? idValue(accountId, "account") : undefined,
    owner: owner ? idValue(owner, "FDE owner") : undefined,
    q: q || undefined,
  };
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
  const result = preserveWhitespace ? value : trimmed;
  if (result.length > max)
    throw new Error(`${label} must be at most ${max} characters.`);
  return result;
}

function optionalUrl(value: unknown, label: string) {
  const max = 2048;
  const raw = optionalText(value, label, max);
  if (!raw) return null;
  const normalized = accountLinkOut(raw);
  if (!normalized)
    throw new Error(
      `${label} must be an HTTP or HTTPS link without credentials.`,
    );
  if (normalized.length > max)
    throw new Error(
      `${label} must be at most ${max} characters after normalization.`,
    );
  return normalized;
}

function optionalDate(value: unknown) {
  const invalid = () =>
    new Error("Enter a valid target go-live date (YYYY-MM-DD).");
  if (value === "" || value === null) return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000")
  )
    throw invalid();
  const date = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw invalid();
  return value;
}

export function parseUseCaseFields(input: unknown): Partial<UseCaseFields> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Provide a use case object.");
  const fields: Partial<UseCaseFields> = {};
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case "accountId":
        fields.accountId = idValue(value, "account");
        break;
      case "deploymentId":
        fields.deploymentId =
          value === "" || value === null ? null : idValue(value, "deployment");
        break;
      case "fdeOwnerId":
        fields.fdeOwnerId = idValue(value, "FDE owner");
        break;
      case "title": {
        const title = optionalText(value, "Title", 120);
        if (!title) throw new Error("Enter a use case title.");
        fields.title = title;
        break;
      }
      case "stage":
        fields.stage = stageValue(value);
        break;
      case "targetGoLiveDate":
        fields.targetGoLiveDate = optionalDate(value);
        break;
      case "successCriteria":
        fields.successCriteria = optionalText(
          value,
          "Success criteria",
          8000,
          true,
        );
        break;
      case "promisedIntegrations":
        fields.promisedIntegrations = optionalText(
          value,
          "Promised integrations",
          8000,
          true,
        );
        break;
      case "complianceNotes":
        fields.complianceNotes = optionalText(
          value,
          "Compliance notes",
          8000,
          true,
        );
        break;
      case "repoUrl":
        fields.repoUrl = optionalUrl(value, "Repository URL");
        break;
      case "trackerUrl":
        fields.trackerUrl = optionalUrl(value, "Tracker URL");
        break;
      default:
        throw new Error("Unsupported use case field.");
    }
  }
  return fields;
}
