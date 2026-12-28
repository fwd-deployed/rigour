import { BookOpen, ExternalLink } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import Markdown from "react-markdown";
import {
  UseCasesIcon,
  DeploymentsPixelIcon,
  UseCasesPixelIcon,
} from "@/components/icons";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import { DeploymentList } from "@/components/deployments/deployment-list";
import { listDeployments } from "@/lib/deployment-store";
import { AccountActions } from "@/components/accounts/account-actions";
import {
  AccountActivity,
  HealthStatus,
} from "@/components/accounts/account-display";
import { AccountContext } from "@/components/context/account-context";
import { listContextSources } from "@/lib/context-index/store";
import { ContactsPanel } from "@/components/accounts/contacts-panel";
import { ScopedActivity } from "@/components/activities/scoped-activity";
import { ScopedAsks } from "@/components/asks/ask-tabs";
import { Breadcrumb } from "@/components/breadcrumb";
import { DetailTabs, type DetailSearch } from "@/components/detail-tabs";
import {
  UseCaseLink,
  GoLiveDate,
} from "@/components/use-cases/use-case-display";
import { StatusExportActions } from "@/components/status-export/status-export-actions";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { getAccount, listAccountOwners } from "@/lib/account-store";
import {
  accountLinkOut,
  accountMarkdownUrl,
  formatArr,
  isUuid,
} from "@/lib/accounts";
import { withActiveContactAccount } from "@/lib/contact-store";
import { listUseCases } from "@/lib/use-case-store";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

export default async function AccountDetail({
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
  const account = await getAccount(id);
  if (!account) notFound();
  const [query, owners] = await Promise.all([
    searchParams,
    listAccountOwners(),
  ]);
  const showingAsks = query.tab === "asks";
  const showingActivity = query.tab === "activity";
  const showingDeployments = query.tab === "deployments";
  const showingContext = query.tab === "context";
  const path = `/accounts/${id}`;
  const overview =
    showingAsks || showingActivity || showingDeployments || showingContext
      ? null
      : await Promise.all([
          withActiveContactAccount(id, (store) => store.list()),
          listUseCases({ accountId: id }),
        ]);
  const [contacts, useCases] = overview ?? [null, []];
  if (overview && !contacts) notFound();
  const links = [
    { label: "Slack channel", href: accountLinkOut(account.slackChannelUrl) },
    { label: "Documentation", href: accountLinkOut(account.docsUrl) },
  ];

  const heading = (
    <>
      <Breadcrumb
        parent={{ href: "/accounts", label: "Accounts" }}
        current={account.name}
      />
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold break-words sm:text-4xl">
            {account.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <HealthStatus health={account.health} />
            <span className="text-muted-foreground">{account.tier}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusExportActions kind="account" id={account.id} />
          {canEdit && (
            <AccountActions account={account} owners={owners} detail />
          )}
        </div>
      </header>
      <DetailTabs path={path} active={query.tab} includeDeployments />
    </>
  );
  if (showingAsks)
    return (
      <>
        {heading}
        <ScopedAsks
          canEdit={canEdit}
          accountId={id}
          path={path}
          query={query}
        />
      </>
    );
  if (showingActivity)
    return (
      <>
        {heading}
        <ScopedActivity
          canEdit={canEdit}
          accountId={account.id}
          path={path}
          query={query}
        />
      </>
    );

  if (showingContext)
    return (
      <>
        {heading}
        <AccountContext
          canEdit={canEdit}
          accountId={id}
          {...await listContextSources(id)}
        />
      </>
    );

  if (showingDeployments)
    return (
      <>
        {heading}
        <section
          className="mt-6 space-y-3"
          aria-labelledby="account-deployments"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="account-deployments" className="font-semibold">
              Deployments
            </h2>
            {canEdit && (
              <DeploymentActions accounts={[{ id, name: account.name }]} />
            )}
          </div>
          <DeploymentList
            deployments={await listDeployments({ accountId: id })}
          />
        </section>
      </>
    );

  return (
    <>
      {heading}
      <Card className="mt-6 p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              FDE Owner
            </dt>
            <dd className="text-sm font-semibold">{account.fdeOwner.name}</dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Partner Owner
            </dt>
            <dd className="text-sm font-semibold">
              {account.partnerOwner || "—"}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              ARR
            </dt>
            <dd className="text-sm font-semibold">{formatArr(account.arr)}</dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Last Activity
            </dt>
            <dd className="text-sm font-semibold">
              <AccountActivity
                value={account.lastActivityAt}
                emphasizeQuiet={account.health === "Green"}
              />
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
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-link hover:bg-secondary"
                >
                  {label} <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ),
          )}
        </section>
      )}
      <section className="mt-6" aria-labelledby="environment-heading">
        <Card className="p-5">
          <h2
            id="environment-heading"
            className="mb-3 flex items-center gap-2 font-semibold"
          >
            <BookOpen aria-hidden className="size-4 text-link" /> Environment
            Notes
          </h2>
          {account.environmentNotes ? (
            <div className="space-y-3 text-sm leading-relaxed break-words text-muted-foreground [&_a]:text-link [&_a]:underline [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ms-5 [&_ol]:list-decimal [&_pre]:overflow-auto [&_ul]:list-disc">
              <Markdown
                skipHtml
                disallowedElements={["img"]}
                urlTransform={accountMarkdownUrl}
              >
                {account.environmentNotes}
              </Markdown>
            </div>
          ) : (
            <EmptyState
              compact
              icon={DeploymentsPixelIcon}
              title="No environment notes yet."
              description="VPNs, quirks, and tribal knowledge belong here."
            />
          )}
        </Card>
      </section>
      {contacts && (
        <ContactsPanel canEdit={canEdit} accountId={id} contacts={contacts} />
      )}
      <section className="mt-6" aria-labelledby="account-use-cases-heading">
        <Card className="overflow-hidden">
          <h2
            id="account-use-cases-heading"
            className="flex items-center gap-2 p-5 font-semibold"
          >
            <UseCasesIcon aria-hidden className="size-4 text-link" /> Use Cases
          </h2>
          {useCases.length ? (
            <ul className="rows divide-y divide-border border-t border-border">
              {useCases.map((useCase) => (
                <li
                  key={useCase.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <UseCaseLink id={useCase.id} title={useCase.title} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-xs text-muted-foreground">
                      <GoLiveDate
                        date={useCase.targetGoLiveDate}
                        empty="No go-live date"
                      />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {useCase.stage}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={UseCasesPixelIcon}
              title="No use cases for this account yet."
              description="Add the first workflow you are helping them ship."
              className="border-t border-border"
            />
          )}
        </Card>
      </section>
    </>
  );
}
