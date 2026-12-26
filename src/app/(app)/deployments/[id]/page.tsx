import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { HealthBadge } from "@/components/accounts/account-display";
import { ScopedActivity } from "@/components/activities/scoped-activity";
import { askTabFilters, ScopedAsks } from "@/components/asks/ask-tabs";
import { DetailTabs, type DetailSearch } from "@/components/detail-tabs";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import {
  DeploymentNotes,
  GoLiveDate,
} from "@/components/deployments/deployment-display";
import { StageSelect } from "@/components/deployments/deployment-stage";
import { StatusExportActions } from "@/components/status-export/status-export-actions";
import { Card } from "@/components/ui/card";
import { listAccountOwners } from "@/lib/account-store";
import { accountLinkOut, isUuid } from "@/lib/accounts";
import { getDeployment, listDeploymentAccounts } from "@/lib/deployment-store";
import { currentUser } from "@/lib/session";

export default async function DeploymentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: DetailSearch;
}) {
  if (!(await currentUser())) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const deployment = await getDeployment(id);
  if (!deployment) notFound();
  const [accounts, owners, query] = await Promise.all([
    listDeploymentAccounts(),
    listAccountOwners(),
    searchParams,
  ]);
  const showingAsks = query.tab === "asks";
  const path = `/deployments/${id}`;
  const links = [
    { label: "Repository", href: accountLinkOut(deployment.repoUrl) },
    { label: "Project tracker", href: accountLinkOut(deployment.trackerUrl) },
  ];

  const heading = (
    <>
      <Link
        href="/deployments"
        className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4" /> All deployments
      </Link>
      <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold tracking-[.16em] text-primary uppercase">
            Deployment
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight break-words sm:text-5xl">
            {deployment.title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              href={`/accounts/${deployment.account.id}`}
              className="text-sm font-semibold text-primary hover:underline"
            >
              {deployment.account.name}
            </Link>
            <HealthBadge health={deployment.account.health} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusExportActions kind="deployment" id={deployment.id} />
          <DeploymentActions
            deployment={deployment}
            accounts={accounts}
            owners={owners}
          />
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
          accountId={deployment.accountId}
          deploymentId={id}
          path={path}
          filters={askTabFilters(query)}
        />
      </>
    );
  if (query.tab === "activity")
    return (
      <>
        {heading}
        <ScopedActivity
          accountId={deployment.accountId}
          deploymentId={deployment.id}
          path={path}
          rawKind={query.kind}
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
              Stage
            </dt>
            <dd className="max-w-40">
              <StageSelect
                id={id}
                title={deployment.title}
                stage={deployment.stage}
              />
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Target go-live
            </dt>
            <dd className="text-sm font-semibold">
              <GoLiveDate date={deployment.targetGoLiveDate} />
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              FDE owner
            </dt>
            <dd className="text-sm font-semibold">
              {deployment.fdeOwner.name}
            </dd>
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
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-primary hover:bg-secondary"
                >
                  {label} <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ),
          )}
        </section>
      )}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <DeploymentNotes
          title="Success criteria & evals"
          value={deployment.successCriteria}
        />
        <DeploymentNotes
          title="Compliance notes"
          value={deployment.complianceNotes}
        />
      </div>
      <div className="mt-4">
        <DeploymentNotes
          title="Promised integrations"
          value={deployment.promisedIntegrations}
        />
      </div>
    </>
  );
}
