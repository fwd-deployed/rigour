import { Building2, Columns3, GitBranch, List, User } from "lucide-react";
import { redirect } from "next/navigation";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import {
  DeploymentLink,
  GoLiveDate,
} from "@/components/deployments/deployment-display";
import { StageSelect } from "@/components/deployments/deployment-stage";
import { FilterToolbar } from "@/components/filter-toolbar";
import { SegmentedNav } from "@/components/segmented-nav";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listAccountOwners } from "@/lib/account-store";
import {
  type DeploymentDetails,
  listDeploymentAccounts,
  listDeployments,
} from "@/lib/deployment-store";
import { parseDeploymentFilters } from "@/lib/deployment-validation";
import { deploymentStages } from "@/lib/deployments";
import { queryHref, toSearchParams, withoutFilters } from "@/lib/filter-query";
import { currentUser } from "@/lib/session";

function DeploymentSummary({
  deployment,
  compact,
}: {
  deployment: DeploymentDetails;
  compact?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5 text-sm">
      <DeploymentLink id={deployment.id} title={deployment.title} />
      <div
        className={
          compact
            ? "grid gap-y-1 text-xs text-muted-foreground"
            : "flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
        }
      >
        <GoLiveDate
          date={deployment.targetGoLiveDate}
          empty="No go-live date"
        />
        <span>{deployment.account.name}</span>
        <span>FDE: {deployment.fdeOwner.name}</span>
      </div>
    </div>
  );
}

function BoardCard({ deployment }: { deployment: DeploymentDetails }) {
  return (
    <Card className="space-y-2 p-2.5">
      <DeploymentSummary deployment={deployment} compact />
      <StageSelect
        id={deployment.id}
        title={deployment.title}
        stage={deployment.stage}
      />
    </Card>
  );
}

export default async function Deployments({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const query = toSearchParams(await searchParams);
  let filters;
  try {
    filters = parseDeploymentFilters(query);
  } catch {
    redirect("/deployments");
  }
  const view = query.get("view") === "list" ? "list" : "board";
  const [deployments, accounts, owners] = await Promise.all([
    listDeployments(filters),
    listDeploymentAccounts(),
    listAccountOwners(),
  ]);
  const filtered = Object.values(filters).some(Boolean);
  const views = [
    { key: "board", label: "Stage board", icon: Columns3 },
    { key: "list", label: "List", icon: List },
  ] as const;
  const facets = [
    {
      name: "stage",
      label: "Stage",
      icon: GitBranch,
      value: filters.stage,
      options: deploymentStages.map((value) => ({ value, label: value })),
    },
    {
      name: "accountId",
      label: "Account",
      icon: Building2,
      value: filters.accountId,
      options: accounts.map(({ id, name }) => ({ value: id, label: name })),
    },
    {
      name: "owner",
      label: "FDE owner",
      icon: User,
      value: filters.owner,
      options: owners.map(({ id, name }) => ({ value: id, label: name })),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <WorkspaceHeading
          title="Deployments"
          description="Track stages and go-live dates"
        />
        <DeploymentActions
          accounts={accounts}
          owners={owners}
          defaultOwner={user.id}
        />
      </div>
      <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {deployments.length}{" "}
          {deployments.length === 1 ? "deployment" : "deployments"}
        </p>
        <SegmentedNav
          label="Deployment view"
          items={views.map(({ key, label, icon: Icon }) => {
            const nextQuery = withoutFilters(query, ["view"]);
            if (key === "list") nextQuery.set("view", key);
            return {
              href: queryHref("/deployments", nextQuery),
              active: view === key,
              label: (
                <>
                  <Icon aria-hidden className="size-4" />
                  {label}
                </>
              ),
            };
          })}
        />
      </div>
      <div className="mb-3">
        <FilterToolbar
          path="/deployments"
          query={query}
          search={{
            label: "Search deployments",
            placeholder: "Title or account",
            value: filters.q,
          }}
          facets={facets}
        />
      </div>
      {!deployments.length && (
        <p className="mb-4 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          {filtered
            ? "No deployments match these filters."
            : accounts.length
              ? "No deployments yet."
              : "Add an account first."}
        </p>
      )}
      {view === "board" ? (
        <Card className="frame max-w-full min-w-0">
          <div className="min-w-0 max-w-full overflow-x-auto p-1.5">
            <div
              className="grid min-w-250 grid-cols-6 items-stretch gap-2"
              aria-label="Deployment stage board"
            >
              {deploymentStages.map((stage) => {
                const items = deployments.filter(
                  (deployment) => deployment.stage === stage,
                );
                return (
                  <section
                    key={stage}
                    aria-label={stage}
                    className="min-h-40 min-w-0 rounded-lg border border-border bg-secondary/45 p-2"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-1">
                      <h2 className="text-sm font-semibold">{stage}</h2>
                      <span className="text-xs text-muted-foreground">
                        {items.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {items.length ? (
                        items.map((deployment) => (
                          <BoardCard
                            key={deployment.id}
                            deployment={deployment}
                          />
                        ))
                      ) : (
                        <p className="rounded-md border border-dashed border-border px-2 py-3 text-center text-xs text-muted-foreground">
                          No deployments
                        </p>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </Card>
      ) : (
        deployments.length > 0 && (
          <Card className="frame overflow-hidden">
            <div className="overflow-x-auto">
              <table
                aria-label="Deployments"
                className="w-full text-left text-sm"
              >
                <thead className="bg-secondary/70 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Deployment
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-end font-semibold"
                    >
                      Stage
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {deployments.map((deployment) => (
                    <tr key={deployment.id}>
                      <th
                        scope="row"
                        className="px-4 py-3 align-top font-normal"
                      >
                        <DeploymentSummary deployment={deployment} />
                      </th>
                      <td className="w-px px-4 py-3 text-end align-top">
                        <div className="w-36">
                          <StageSelect
                            id={deployment.id}
                            title={deployment.title}
                            stage={deployment.stage}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      )}
    </>
  );
}
