import { ArrowLeft, BookOpen, ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Markdown from "react-markdown";
import { DeploymentsIcon } from "@/components/icons";
import { AccountActions } from "@/components/accounts/account-actions";
import {
  AccountActivity,
  HealthStatus,
} from "@/components/accounts/account-display";
import { ContactsPanel } from "@/components/accounts/contacts-panel";
import { ScopedActivity } from "@/components/activities/scoped-activity";
import { askTabFilters, ScopedAsks } from "@/components/asks/ask-tabs";
import { DetailTabs, type DetailSearch } from "@/components/detail-tabs";
import {
  DeploymentLink,
  GoLiveDate,
} from "@/components/deployments/deployment-display";
import { StatusExportActions } from "@/components/status-export/status-export-actions";
import { Card } from "@/components/ui/card";
import { getAccount, listAccountOwners } from "@/lib/account-store";
import {
  accountLinkOut,
  accountMarkdownUrl,
  formatArr,
  isUuid,
} from "@/lib/accounts";
import { withActiveContactAccount } from "@/lib/contact-store";
import { listDeployments } from "@/lib/deployment-store";
import { currentUser } from "@/lib/session";

export default async function AccountDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: DetailSearch;
}) {
  if (!(await currentUser())) redirect("/login");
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
  const path = `/accounts/${id}`;
  const overview =
    showingAsks || showingActivity
      ? null
      : await Promise.all([
          withActiveContactAccount(id, (store) => store.list()),
          listDeployments({ accountId: id }),
        ]);
  const [contacts, deployments] = overview ?? [null, []];
  if (overview && !contacts) notFound();
  const links = [
    { label: "Slack channel", href: accountLinkOut(account.slackChannelUrl) },
    { label: "Documentation", href: accountLinkOut(account.docsUrl) },
  ];

  const heading = (
    <>
      <Link
        href="/accounts"
        className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4" /> All accounts
      </Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold break-words sm:text-3xl">
            {account.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <HealthStatus health={account.health} />
            <span className="text-muted-foreground">{account.tier}</span>
            {account.industry && (
              <span className="text-muted-foreground">{account.industry}</span>
            )}
            {account.domain && (
              <span className="text-muted-foreground">{account.domain}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusExportActions kind="account" id={account.id} />
          <AccountActions account={account} owners={owners} detail />
        </div>
      </header>
      <DetailTabs path={path} active={query.tab} />
    </>
  );
  if (showingAsks)
    return (
      <>
        {heading}
        <ScopedAsks accountId={id} path={path} filters={askTabFilters(query)} />
      </>
    );
  if (showingActivity)
    return (
      <>
        {heading}
        <ScopedActivity
          accountId={account.id}
          path={path}
          rawKind={query.kind}
        />
      </>
    );

  return (
    <>
      {heading}
      <Card className="mt-6 p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              FDE owner
            </dt>
            <dd className="text-sm font-semibold">{account.fdeOwner.name}</dd>
          </div>
          <div>
            <dt className="mb-1 text-xs font-medium text-muted-foreground">
              Partner owner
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
              Last activity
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
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-primary hover:bg-secondary"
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
            <BookOpen aria-hidden className="size-4 text-primary" /> Environment
            notes
          </h2>
          {account.environmentNotes ? (
            <div className="space-y-3 text-sm leading-relaxed break-words text-muted-foreground [&_a]:text-primary [&_a]:underline [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ms-5 [&_ol]:list-decimal [&_pre]:overflow-auto [&_ul]:list-disc">
              <Markdown
                skipHtml
                disallowedElements={["img"]}
                urlTransform={accountMarkdownUrl}
              >
                {account.environmentNotes}
              </Markdown>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No environment notes yet.
            </p>
          )}
        </Card>
      </section>
      {contacts && <ContactsPanel accountId={id} contacts={contacts} />}
      <section className="mt-6" aria-labelledby="account-deployments-heading">
        <Card className="overflow-hidden">
          <h2
            id="account-deployments-heading"
            className="flex items-center gap-2 p-5 font-semibold"
          >
            <DeploymentsIcon aria-hidden className="size-4 text-primary" />{" "}
            Deployments
          </h2>
          {deployments.length ? (
            <ul className="divide-y divide-border border-t border-border">
              {deployments.map((deployment) => (
                <li
                  key={deployment.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <DeploymentLink id={deployment.id} title={deployment.title} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-xs text-muted-foreground">
                      <GoLiveDate
                        date={deployment.targetGoLiveDate}
                        empty="No go-live date"
                      />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {deployment.stage}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-border px-5 py-6 text-sm text-muted-foreground">
              No deployments for this account yet.
            </p>
          )}
        </Card>
      </section>
    </>
  );
}
