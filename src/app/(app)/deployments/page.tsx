import { Columns3, List } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import {
  DeploymentLink,
  GoLiveDate,
  StageBadge,
} from "@/components/deployments/deployment-display";
import { StageSelect } from "@/components/deployments/deployment-stage";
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
import { currentUser } from "@/lib/session";

const input =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm";

function BoardCard({ deployment }: { deployment: DeploymentDetails }) {
  return (
    <Card className="space-y-2 p-2.5 text-sm">
      <DeploymentLink id={deployment.id} title={deployment.title} />
      <p className="text-xs text-muted-foreground">{deployment.account.name}</p>
      <dl className="space-y-1 text-xs">
        <div>
          <dt className="inline text-muted-foreground">Go-live: </dt>
          <dd className="inline">
            <GoLiveDate date={deployment.targetGoLiveDate} />
          </dd>
        </div>
        <div>
          <dt className="inline text-muted-foreground">FDE: </dt>
          <dd className="inline">{deployment.fdeOwner.name}</dd>
        </div>
      </dl>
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
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query.set(key, first);
  }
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
  const clearHref = view === "list" ? "/deployments?view=list" : "/deployments";
  const views = [
    { key: "board", label: "Stage board", icon: Columns3 },
    { key: "list", label: "List", icon: List },
  ] as const;
  const optionFilters = [
    {
      key: "accountId",
      label: "Account",
      value: filters.accountId,
      options: accounts,
    },
    { key: "owner", label: "FDE owner", value: filters.owner, options: owners },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <WorkspaceHeading
          title="Deployments"
          description="Follow each implementation from scoping through production handover."
        />
        <DeploymentActions
          accounts={accounts}
          owners={owners}
          defaultOwner={user.id}
        />
      </div>
      <Card className="mt-6 p-4">
        <form
          key={JSON.stringify([
            filters.q,
            filters.accountId,
            filters.owner,
            filters.stage,
            view,
          ])}
          method="get"
          action="/deployments"
          className="flex flex-wrap items-end gap-3"
        >
          {view === "list" && <input type="hidden" name="view" value="list" />}
          {filters.stage && (
            <input type="hidden" name="stage" value={filters.stage} />
          )}
          <label className="min-w-40 flex-1 text-xs font-semibold">
            Search deployments
            <input
              className={input}
              name="q"
              defaultValue={filters.q}
              maxLength={200}
              placeholder="Title or account"
            />
          </label>
          {optionFilters.map(({ key, label, value, options }) => (
            <label className="min-w-28 text-xs font-semibold" key={key}>
              {label}
              <select className={input} name={key} defaultValue={value ?? ""}>
                <option value="">All</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="submit"
            className="min-h-9 rounded-md border border-border bg-secondary px-3 text-sm font-medium hover:brightness-95"
          >
            Apply filters
          </button>
          {filtered && (
            <Link
              href={clearHref}
              className="inline-flex min-h-9 items-center text-sm text-primary hover:underline"
            >
              Clear filters
            </Link>
          )}
        </form>
      </Card>
      <div className="my-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {deployments.length}{" "}
          {deployments.length === 1 ? "deployment" : "deployments"}
        </p>
        <nav
          aria-label="Deployment view"
          className="inline-flex gap-1 rounded-lg border border-border bg-card p-1"
        >
          {views.map(({ key, label, icon: Icon }) => {
            const nextQuery = new URLSearchParams(query);
            if (key === "board") nextQuery.delete("view");
            else nextQuery.set("view", key);
            const search = nextQuery.toString();
            return (
              <Link
                key={key}
                href={search ? `/deployments?${search}` : "/deployments"}
                aria-current={view === key ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium ${view === key ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary"}`}
              >
                <Icon aria-hidden className="size-4" />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
      {!deployments.length && (
        <p className="mb-4 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          {filtered
            ? "No deployments match these filters."
            : accounts.length
              ? "No deployments yet. Start with a kickoff."
              : "Create an account before kicking off a deployment."}
        </p>
      )}
      {view === "board" ? (
        <div className="overflow-x-auto pb-3">
          <div
            className="grid min-w-[840px] grid-cols-6 items-stretch gap-2"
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
                    <h2>
                      <StageBadge stage={stage} />
                    </h2>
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
      ) : (
        deployments.length > 0 && (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table
                aria-label="Deployments"
                className="w-full min-w-155 text-left text-sm"
              >
                <thead className="bg-secondary/70 text-xs text-muted-foreground">
                  <tr>
                    {[
                      "Deployment",
                      "Account",
                      "Target go-live",
                      "FDE owner",
                      "Stage",
                    ].map((label) => (
                      <th
                        scope="col"
                        key={label}
                        className="px-4 py-3 font-semibold"
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {deployments.map((deployment) => (
                    <tr key={deployment.id}>
                      <th scope="row" className="px-4 py-3">
                        <DeploymentLink
                          id={deployment.id}
                          title={deployment.title}
                        />
                      </th>
                      <td className="px-4 py-3">{deployment.account.name}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <GoLiveDate date={deployment.targetGoLiveDate} />
                      </td>
                      <td className="px-4 py-3">{deployment.fdeOwner.name}</td>
                      <td className="px-4 py-3">
                        <StageSelect
                          id={deployment.id}
                          title={deployment.title}
                          stage={deployment.stage}
                        />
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
