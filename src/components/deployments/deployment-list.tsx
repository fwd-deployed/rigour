import Link from "next/link";
import type { DeploymentDetails } from "@/lib/deployment-store";
import { DeploymentsPixelIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

const columns = [
  "Deployment",
  "Account",
  "Type",
  "Environment",
  "Cloud",
  "Status",
  "Connectors",
];

export function DeploymentList({
  deployments,
  filtered = false,
}: {
  deployments: DeploymentDetails[];
  filtered?: boolean;
}) {
  if (!deployments.length) {
    return (
      <Card>
        <EmptyState
          icon={DeploymentsPixelIcon}
          title={
            filtered
              ? "No deployments match these filters."
              : "No deployments yet."
          }
          description={
            filtered
              ? "Those racks are empty. Loosen a filter and try again."
              : "Add one to map where each customer runs and how they connect."
          }
        />
      </Card>
    );
  }
  return (
    <Card className="frame overflow-hidden">
      <div className="min-w-0 max-w-full overflow-x-auto">
        <table
          aria-label="Deployments"
          className="w-full min-w-190 text-left text-sm"
        >
          <thead className="bg-secondary/70 text-xs text-muted-foreground">
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="px-3 py-3 font-semibold first:ps-4 last:pe-4"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="rows divide-y divide-border">
            {deployments.map((deployment) => (
              <tr key={deployment.id} className="hover:bg-secondary/30">
                <th scope="row" className="px-3 py-3 ps-4 font-normal">
                  <Link
                    href={`/deployments/${deployment.id}`}
                    className="font-semibold text-foreground wrap-anywhere hover:text-link hover:underline"
                  >
                    {deployment.name}
                  </Link>
                </th>
                <td className="px-3 py-3">{deployment.account.name}</td>
                <td className="px-3 py-3 text-muted-foreground">
                  {deployment.deploymentType}
                </td>
                <td className="px-3 py-3 text-muted-foreground">
                  {deployment.environment}
                </td>
                <td className="px-3 py-3 text-muted-foreground">
                  {[deployment.cloudProvider, deployment.region]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td className="px-3 py-3">
                  <Badge variant="secondary">{deployment.status}</Badge>
                </td>
                <td className="px-3 py-3 pe-4 text-xs text-muted-foreground wrap-anywhere">
                  {deployment.connectors.length
                    ? deployment.connectors.map(({ name }) => name).join(" · ")
                    : "No connectors or private links"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
