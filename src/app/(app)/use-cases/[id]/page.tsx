import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { HealthStatus } from "@/components/accounts/account-display";
import { ScopedActivity } from "@/components/activities/scoped-activity";
import { ScopedAsks } from "@/components/asks/ask-tabs";
import { Breadcrumb } from "@/components/breadcrumb";
import { DetailTabs, type DetailSearch } from "@/components/detail-tabs";
import { UseCaseActions } from "@/components/use-cases/use-case-actions";
import {
  UseCaseNotes,
  GoLiveDate,
} from "@/components/use-cases/use-case-display";
import { StageSelect } from "@/components/use-cases/use-case-stage";
import { StatusExportActions } from "@/components/status-export/status-export-actions";
import { Card } from "@/components/ui/card";
import { listAccountOwners } from "@/lib/account-store";
import { accountLinkOut, isUuid } from "@/lib/accounts";
import { listDeploymentOptions } from "@/lib/deployment-store";
import { getUseCase, listUseCaseAccounts } from "@/lib/use-case-store";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

export default async function UseCaseDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: DetailSearch;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const useCase = await getUseCase(id);
  if (!useCase) notFound();
  const [accounts, owners, query, deployments] = await Promise.all([
    listUseCaseAccounts(),
    listAccountOwners(),
    searchParams,
    listDeploymentOptions(),
  ]);
  const showingAsks = query.tab === "asks";
  const path = `/use-cases/${id}`;
  const links = [
    { label: "Repository", href: accountLinkOut(useCase.repoUrl) },
    { label: "Project tracker", href: accountLinkOut(useCase.trackerUrl) },
  ];

  const heading = (
    <>
      <Breadcrumb
        parent={{ href: "/use-cases", label: "Use Cases" }}
        current={useCase.title}
      />
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold break-words sm:text-4xl">
            {useCase.title}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <HealthStatus health={useCase.account.health} />
            <Link
              href={`/accounts/${useCase.account.id}`}
              className="text-sm font-semibold text-link hover:underline"
            >
              {useCase.account.name}
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusExportActions kind="useCase" id={useCase.id} />
          {canEdit && (
            <UseCaseActions
              deployments={deployments}
              useCase={useCase}
              accounts={accounts}
              owners={owners}
            />
          )}
        </div>
      </header>
      <DetailTabs path={path} active={query.tab} />
    </>
  );
  if (showingAsks)
    return (
      <>
        {heading}
        <ScopedAsks
          canEdit={canEdit}
          accountId={useCase.accountId}
          useCaseId={id}
          path={path}
          query={query}
        />
      </>
    );
  if (query.tab === "activity")
    return (
      <>
        {heading}
        <ScopedActivity
          canEdit={canEdit}
          accountId={useCase.accountId}
          useCaseId={useCase.id}
          path={path}
          query={query}
        />
      </>
    );

  return (
    <>
      {heading}
      <Card className="mt-6 p-5">
        <dl className="grid grid-cols-2 items-start gap-5 sm:grid-cols-3">
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Deployment
            </dt>
            <dd className="text-sm">
              {useCase.deployment ? (
                <Link
                  href={`/deployments/${useCase.deployment.id}`}
                  className="text-link hover:underline"
                >
                  {useCase.deployment.name}
                </Link>
              ) : (
                "Not set"
              )}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Stage
            </dt>
            <dd className="max-w-40">
              <StageSelect
                canEdit={canEdit}
                id={id}
                title={useCase.title}
                stage={useCase.stage}
              />
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Target Go-Live
            </dt>
            <dd className="text-sm font-semibold">
              <GoLiveDate date={useCase.targetGoLiveDate} />
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              FDE Owner
            </dt>
            <dd className="text-sm font-semibold">{useCase.fdeOwner.name}</dd>
          </div>
        </dl>
      </Card>
      {links.some(({ href }) => href) && (
        <section
          aria-label="Quick links"
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          <span className="me-1 text-sm font-semibold">Quick links</span>
          {links.map(
            ({ label, href }) =>
              href && (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-link hover:bg-secondary"
                >
                  {label} <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ),
          )}
        </section>
      )}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <UseCaseNotes
          title="Success Criteria & Evals"
          value={useCase.successCriteria}
        />
        <UseCaseNotes
          title="Compliance Notes"
          value={useCase.complianceNotes}
        />
      </div>
      <div className="mt-4">
        <UseCaseNotes
          title="Promised Integrations"
          value={useCase.promisedIntegrations}
        />
      </div>
    </>
  );
}
