export const deploymentTypes = [
  "SaaS",
  "Dedicated SaaS",
  "Self-Hosted / VPC",
  "On-Prem / Air-Gapped",
] as const;
export const cloudProviders = [
  "AWS",
  "GCP",
  "Azure",
  "On-Prem",
  "Other",
] as const;
export const deploymentEnvironments = [
  "Production",
  "Staging",
  "Sandbox",
] as const;
export const deploymentStatuses = [
  "Provisioning",
  "Active",
  "Degraded",
  "Decommissioned",
] as const;

export type DeploymentConnector = {
  name: string;
  kind: string;
  endpointOrTarget: string;
  status: string;
};

export const deploymentFacets = {
  deploymentType: { label: "Deployment type", values: deploymentTypes },
  cloudProvider: { label: "Cloud provider", values: cloudProviders },
  environment: { label: "Environment", values: deploymentEnvironments },
  status: { label: "Status", values: deploymentStatuses },
} as const;

export const deploymentFacetKeys = Object.keys(
  deploymentFacets,
) as (keyof typeof deploymentFacets)[];

export const connectorFields = [
  ["name", "Name"],
  ["kind", "Kind"],
  ["endpointOrTarget", "Endpoint or target"],
  ["status", "Status"],
] as const;

export function readDeploymentFormFields(
  form: FormData,
  connectors: DeploymentConnector[],
  initial?: Record<string, unknown> & { connectors: DeploymentConnector[] },
) {
  const fields = Object.fromEntries(
    [...form].filter(
      ([key, value]) =>
        !initial ||
        value !== String(initial[key] ?? "").replace(/\r\n?/g, "\n"),
    ),
  );
  const toFields = (items: DeploymentConnector[]) =>
    items.map(({ name, kind, endpointOrTarget, status }) => ({
      name,
      kind,
      endpointOrTarget,
      status,
    }));
  const current = toFields(connectors);
  return !initial ||
    JSON.stringify(current) !== JSON.stringify(toFields(initial.connectors))
    ? { ...fields, connectors: current }
    : fields;
}
