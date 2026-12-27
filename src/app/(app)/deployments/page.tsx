import { Cloud, Layers, Server, Signal } from "lucide-react";
import { redirect } from "next/navigation";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import { DeploymentList } from "@/components/deployments/deployment-list";
import { FilterToolbar } from "@/components/filter-toolbar";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listDeployments } from "@/lib/deployment-store";
import {
  deploymentFacets,
  deploymentFacetKeys,
} from "@/lib/deployment-topology";
import { parseDeploymentFilters } from "@/lib/deployment-validation";
import { toSearchParams } from "@/lib/filter-query";
import { currentUser } from "@/lib/session";
import { listUseCaseAccounts } from "@/lib/use-case-store";
import type { DetailSearch } from "@/components/detail-tabs";

const icons = {
  deploymentType: Server,
  cloudProvider: Cloud,
  environment: Layers,
  status: Signal,
};

export default async function DeploymentsPage({
  searchParams,
}: {
  searchParams: DetailSearch;
}) {
  if (!(await currentUser())) redirect("/login");
  const query = toSearchParams(await searchParams);
  let filters;
  try {
    filters = parseDeploymentFilters(query);
  } catch {
    redirect("/deployments");
  }
  const [deployments, accounts] = await Promise.all([
    listDeployments(filters),
    listUseCaseAccounts(),
  ]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <WorkspaceHeading
          title="Deployments"
          description="Track infrastructure topology, networking, and connectors"
        />
        <DeploymentActions accounts={accounts} />
      </div>
      <div className="my-4">
        <FilterToolbar
          path="/deployments"
          query={query}
          search={{
            label: "Search deployments",
            placeholder: "Name or account",
            value: filters.q,
          }}
          facets={deploymentFacetKeys.map((key) => ({
            name: key,
            label: deploymentFacets[key].label,
            icon: icons[key],
            value: filters[key],
            options: deploymentFacets[key].values.map((value) => ({
              value,
              label: value,
            })),
          }))}
        />
      </div>
      <DeploymentList deployments={deployments} filtered={query.size > 0} />
    </>
  );
}
