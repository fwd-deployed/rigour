import type { Deployment } from "@/db/schema";

export const deploymentStages = [
  "Scoping",
  "Validation",
  "Building",
  "Live",
  "Handover",
  "Paused",
] as const satisfies readonly Deployment["stage"][];
export type DeploymentStage = Deployment["stage"];
export type DeploymentFields = Omit<
  Deployment,
  "id" | "createdAt" | "updatedAt"
>;
export type DeploymentFilters = {
  stage?: DeploymentStage;
  accountId?: string;
  owner?: string;
  q?: string;
};

export const stageVariants = {
  Scoping: "outline",
  Validation: "secondary",
  Building: "warning",
  Live: "success",
  Handover: "default",
  Paused: "danger",
} as const satisfies Record<DeploymentStage, string>;

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function formatGoLive(value: string | null) {
  return value ? dateFormat.format(new Date(`${value}T00:00:00Z`)) : "Not set";
}

export function deploymentFormFields(
  form: FormData,
  initial?: DeploymentFields,
) {
  return Object.fromEntries(
    [...form].filter(([key, value]) => {
      const initialValue = initial?.[key as keyof DeploymentFields] ?? "";
      return !initial || value !== initialValue.replace(/\r\n?/g, "\n");
    }),
  );
}
