import Link from "next/link";
import type { DeploymentDetails } from "@/lib/deployment-store";
import { Card } from "@/components/ui/card";

export function DeploymentList({
  deployments,
  filtered = false,
}: {
  deployments: DeploymentDetails[];
  filtered?: boolean;
}) {
  if (!deployments.length) {
    return (
      <Card className="p-5 text-sm text-muted-foreground">
        {filtered
          ? "No deployments match these filters."
          : "No deployments yet."}
      </Card>
    );
  }
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {deployments.map((deployment) => (
        <li key={deployment.id}>
          <Card className="h-full space-y-2 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <Link
                href={`/deployments/${deployment.id}`}
                className="font-semibold text-link [overflow-wrap:anywhere] hover:underline"
              >
                {deployment.name}
              </Link>
              <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium">
                {deployment.status}
              </span>
            </div>
            <p className="text-sm">
              {deployment.account.name} · {deployment.deploymentType} ·{" "}
              {deployment.environment}
            </p>
            <p className="text-sm text-muted-foreground">
              {[deployment.cloudProvider, deployment.region]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {deployment.connectors.length
                ? deployment.connectors.map(({ name }) => name).join(" · ")
                : "No connectors or private links"}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
