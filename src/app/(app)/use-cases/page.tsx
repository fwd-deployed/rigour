import { Building2, Columns3, GitBranch, List, User } from "lucide-react";
import { redirect } from "next/navigation";
import { UseCaseActions } from "@/components/use-cases/use-case-actions";
import {
  UseCaseLink,
  GoLiveDate,
} from "@/components/use-cases/use-case-display";
import { StageSelect } from "@/components/use-cases/use-case-stage";
import { FilterToolbar } from "@/components/filter-toolbar";
import { SegmentedNav } from "@/components/segmented-nav";
import { UseCasesPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listAccountOwners } from "@/lib/account-store";
import { listDeploymentOptions } from "@/lib/deployment-store";
import {
  type UseCaseDetails,
  listUseCaseAccounts,
  listUseCases,
} from "@/lib/use-case-store";
import { parseUseCaseFilters } from "@/lib/use-case-validation";
import { useCaseStages } from "@/lib/use-cases";
import { queryHref, toSearchParams, withoutFilters } from "@/lib/filter-query";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

function UseCaseSummary({
  useCase,
  compact,
}: {
  useCase: UseCaseDetails;
  compact?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5 text-sm">
      <UseCaseLink id={useCase.id} title={useCase.title} />
      <div
        className={
          compact
            ? "grid gap-y-1 text-xs text-muted-foreground"
            : "flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
        }
      >
        <GoLiveDate date={useCase.targetGoLiveDate} empty="No go-live date" />
        <span>{useCase.account.name}</span>
        <span>FDE: {useCase.fdeOwner.name}</span>
      </div>
    </div>
  );
}

function BoardCard({
  useCase,
  canEdit,
}: {
  useCase: UseCaseDetails;
  canEdit: boolean;
}) {
  return (
    <Card className="space-y-2 p-2.5">
      <UseCaseSummary useCase={useCase} compact />
      <StageSelect
        canEdit={canEdit}
        id={useCase.id}
        title={useCase.title}
        stage={useCase.stage}
      />
    </Card>
  );
}

export default async function UseCases({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const query = toSearchParams(await searchParams);
  let filters;
  try {
    filters = parseUseCaseFilters(query);
  } catch {
    redirect("/use-cases");
  }
  const view = query.get("view") === "list" ? "list" : "board";
  const [useCases, accounts, owners, deployments] = await Promise.all([
    listUseCases(filters),
    listUseCaseAccounts(),
    listAccountOwners(),
    listDeploymentOptions(),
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
      options: useCaseStages.map((value) => ({ value, label: value })),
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
      label: "FDE Owner",
      icon: User,
      value: filters.owner,
      options: owners.map(({ id, name }) => ({ value: id, label: name })),
    },
  ];

  return (
    <>
      <WorkspaceHeading
        title="Use Cases"
        description="Track stages and go-live dates"
        actions={
          canEdit && (
            <UseCaseActions
              deployments={deployments}
              accounts={accounts}
              owners={owners}
              defaultOwner={user.id}
            />
          )
        }
      />
      <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {useCases.length} {useCases.length === 1 ? "use case" : "use cases"}
        </p>
        <SegmentedNav
          label="Use Case view"
          items={views.map(({ key, label, icon: Icon }) => {
            const nextQuery = withoutFilters(query, ["view"]);
            if (key === "list") nextQuery.set("view", key);
            return {
              href: queryHref("/use-cases", nextQuery),
              active: view === key,
              name: label,
              label: <Icon aria-hidden className="size-4" />,
            };
          })}
        />
      </div>
      <div className="mb-3">
        <FilterToolbar
          path="/use-cases"
          query={query}
          search={{
            label: "Search use cases",
            placeholder: "Title or account",
            value: filters.q,
          }}
          facets={facets}
        />
      </div>
      {!useCases.length && (
        <Card className="mb-4">
          <EmptyState
            compact
            icon={UseCasesPixelIcon}
            title={
              filtered
                ? "No use cases match these filters."
                : accounts.length
                  ? "No use cases yet."
                  : "Add an account first."
            }
            description={
              filtered
                ? "Nothing on this launchpad. Loosen a filter."
                : "Every rollout starts somewhere. Track one from discovery to production."
            }
          />
        </Card>
      )}
      {view === "board" ? (
        <Card className="frame max-w-full min-w-0">
          <div className="min-w-0 max-w-full overflow-x-auto p-1.5">
            <div
              className="grid min-w-250 grid-cols-6 items-stretch gap-2"
              aria-label="Use Case stage board"
            >
              {useCaseStages.map((stage) => {
                const items = useCases.filter(
                  (useCase) => useCase.stage === stage,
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
                    <div className="rows space-y-2">
                      {items.length ? (
                        items.map((useCase) => (
                          <BoardCard
                            canEdit={canEdit}
                            key={useCase.id}
                            useCase={useCase}
                          />
                        ))
                      ) : (
                        <p className="rounded-md border border-dashed border-border px-2 py-3 text-center text-xs text-muted-foreground">
                          No use cases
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
        useCases.length > 0 && (
          <Card className="frame overflow-hidden">
            <div className="overflow-x-auto">
              <table
                aria-label="Use Cases"
                className="w-full text-left text-sm"
              >
                <thead className="bg-secondary/70 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Use Case
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-end font-semibold"
                    >
                      Stage
                    </th>
                  </tr>
                </thead>
                <tbody className="rows divide-y divide-border">
                  {useCases.map((useCase) => (
                    <tr key={useCase.id}>
                      <th
                        scope="row"
                        className="px-4 py-3 align-top font-normal"
                      >
                        <UseCaseSummary useCase={useCase} />
                      </th>
                      <td className="w-px px-4 py-3 text-end align-top">
                        <div className="w-36">
                          <StageSelect
                            canEdit={canEdit}
                            id={useCase.id}
                            title={useCase.title}
                            stage={useCase.stage}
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
