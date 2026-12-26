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

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function formatGoLive(value: string | null) {
  return value ? dateFormat.format(new Date(`${value}T00:00:00Z`)) : "Not set";
}

export function goLiveHorizon(target: string, now: Date) {
  const today = now.toISOString().slice(0, 10);
  const days = (Date.parse(target) - Date.parse(today)) / 86_400_000;
  if (days === 0) return { text: "Due today", overdue: false };
  const absolute = Math.abs(days);
  const duration = `${absolute} ${absolute === 1 ? "day" : "days"}`;
  return days < 0
    ? { text: `${duration} overdue`, overdue: true }
    : { text: `In ${duration}`, overdue: false };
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
