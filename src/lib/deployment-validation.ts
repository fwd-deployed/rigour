import type { Deployment } from "@/db/schema";
import { isUuid } from "./accounts";
import {
  connectorFields,
  deploymentFacets,
  deploymentFacetKeys,
} from "./deployment-topology";

export type DeploymentFields = Omit<
  Deployment,
  "id" | "createdAt" | "updatedAt"
>;
export type DeploymentFilters = Partial<
  Pick<DeploymentFields, "accountId" | keyof typeof deploymentFacets>
> & { q?: string };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an object.");
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, limit: number, preserve = false) {
  if (value === null) return null;
  if (typeof value !== "string" || value.includes("\0") || value.length > limit)
    throw new Error(`${label} must be text of at most ${limit} characters.`);
  return value.trim() ? (preserve ? value : value.trim()) : null;
}

function requiredText(value: unknown, label: string, limit: number) {
  const result = text(value, label, limit);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

function accountId(value: unknown) {
  if (typeof value !== "string" || !isUuid(value))
    throw new Error("Choose a valid account.");
  return value;
}

function facet<K extends keyof typeof deploymentFacets>(
  key: K,
  value: unknown,
) {
  const { label, values } = deploymentFacets[key];
  const option = (values as (typeof deploymentFacets)[K]["values"]).find(
    (option): option is (typeof deploymentFacets)[K]["values"][number] =>
      option === value,
  );
  if (!option) throw new Error(`Choose a valid ${label.toLowerCase()}.`);
  return option;
}

export function parseDeploymentFilters(
  params: URLSearchParams,
): DeploymentFilters {
  const account = params.get("accountId");
  return {
    accountId: account ? accountId(account) : undefined,
    q: text(params.get("q"), "Search", 200) ?? undefined,
    ...Object.fromEntries(
      deploymentFacetKeys.flatMap((key) => {
        const value = params.get(key);
        return value ? [[key, facet(key, value)]] : [];
      }),
    ),
  };
}

export function parseDeploymentFields(input: unknown) {
  const fields: Partial<DeploymentFields> = {};
  for (const [key, value] of Object.entries(object(input))) {
    switch (key) {
      case "name":
        fields.name = requiredText(value, "Name", 120);
        break;
      case "accountId":
        fields.accountId = accountId(value);
        break;
      case "deploymentType":
        fields.deploymentType = facet(key, value);
        break;
      case "environment":
        fields.environment = facet(key, value);
        break;
      case "status":
        fields.status = facet(key, value);
        break;
      case "cloudProvider":
        fields.cloudProvider = facet(key, value);
        break;
      case "region":
        fields.region = text(value, "Region", 120);
        break;
      case "networkingStack":
        fields.networkingStack = text(value, "Networking stack", 8000, true);
        break;
      case "securityAndComplianceNotes":
        fields.securityAndComplianceNotes = text(
          value,
          "Security and compliance notes",
          8000,
          true,
        );
        break;
      case "connectors":
        if (!Array.isArray(value) || value.length > 30)
          throw new Error("Provide up to 30 connectors or private links.");
        fields.connectors = value.map((item) => {
          const connector = object(item);
          return Object.fromEntries(
            connectorFields.map(([field, label]) => [
              field,
              requiredText(
                connector[field],
                `Connector ${label.toLowerCase()}`,
                300,
              ),
            ]),
          ) as DeploymentFields["connectors"][number];
        });
        break;
      default:
        throw new Error("Unsupported deployment field.");
    }
  }
  return fields;
}
