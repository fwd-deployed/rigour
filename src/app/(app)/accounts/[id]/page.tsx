import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Layers3,
  MessageSquare,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Markdown from "react-markdown";
import { AccountActions } from "@/components/accounts/account-actions";
import {
  AccountActivity,
  HealthBadge,
} from "@/components/accounts/account-display";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getAccount, listAccountOwners } from "@/lib/account-store";
import { formatArr, isUuid } from "@/lib/accounts";
import { currentUser } from "@/lib/session";

const sections = [
  {
    title: "Contacts",
    icon: UsersRound,
    description: "Customer champions and stakeholders will appear here.",
    pr: "PR 5",
  },
  {
    title: "Deployments",
    icon: Layers3,
    description: "Implementation work and milestones will appear here.",
    pr: "PR 6",
  },
  {
    title: "Asks & activities",
    icon: MessageSquare,
    description:
      "Requests, follow-ups, and the account’s timeline will appear here.",
    pr: "PR 7–8",
  },
];

function linkOut(value: string | null) {
  const url = value ? URL.parse(value) : null;
  return url &&
    (url.protocol === "https:" || url.protocol === "http:") &&
    !url.username &&
    !url.password
    ? url.href
    : null;
}

export default async function AccountDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await currentUser())) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const account = await getAccount(id);
  if (!account) notFound();
  const owners = await listAccountOwners();
  const links = [
    { label: "Slack channel", href: linkOut(account.slackChannelUrl) },
    { label: "Documentation", href: linkOut(account.docsUrl) },
  ];

  return (
    <>
      <Link
        href="/accounts"
        className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4" /> All accounts
      </Link>
      <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <HealthBadge health={account.health} />
            <Badge variant="outline">{account.tier}</Badge>
          </div>
          <h1 className="mt-3 font-serif text-4xl tracking-tight break-words sm:text-5xl">
            {account.name}
          </h1>
          {account.domain && (
            <p className="mt-2 text-sm text-muted-foreground">
              {account.domain}
            </p>
          )}
        </div>
        <AccountActions account={account} owners={owners} detail />
      </header>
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
              <AccountActivity value={account.lastActivityAt} />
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
                urlTransform={(url) => linkOut(url) ?? ""}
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
      <div className="mt-6 grid gap-3 lg:grid-cols-3">
        {sections.map(({ title, icon: Icon, description, pr }) => (
          <Card key={title} className="p-5">
            <div className="mb-3 flex justify-between gap-2">
              <Icon aria-hidden className="size-5 text-primary" />
              <Badge variant="outline">{pr}</Badge>
            </div>
            <h2 className="text-sm font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </Card>
        ))}
      </div>
    </>
  );
}
