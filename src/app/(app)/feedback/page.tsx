import {
  ArrowUpRight,
  Flag,
  Layers3,
  Link2Off,
  MessageSquare,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import Markdown from "react-markdown";
import { DigestActions } from "@/components/feedback/digest-actions";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { accountLinkOut, accountMarkdownUrl } from "@/lib/accounts";
import { askPriorities, askStatuses } from "@/lib/asks";
import {
  feedbackStats,
  generateFeedbackDigestMarkdown,
  issueLinkOptions,
  listFeedback,
  parseFeedbackFilters,
} from "@/lib/feedback";
import { currentUser } from "@/lib/session";

const input =
  "mt-1.5 block min-h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm font-normal";
const priorityVariants = {
  P0: "danger",
  P1: "warning",
  P2: "outline",
} as const;
const statusVariants = {
  Open: "secondary",
  "In Progress": "default",
  Blocked: "danger",
  Done: "success",
  "Won't Do": "outline",
} as const;
const recordLink = "font-medium text-primary hover:underline";

function trackerLabel(url: string) {
  const hostname = new URL(url).hostname;
  if (hostname === "github.com") return "GitHub";
  if (hostname === "linear.app") return "Linear";
  return "Issue";
}

export default async function Feedback({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await currentUser())) redirect("/login");
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query.set(key, first);
  }
  const filters = parseFeedbackFilters(query);
  const filtered = Object.values(filters).some(Boolean);
  const allRequest = listFeedback({});
  const [all, items] = await Promise.all([
    allRequest,
    filtered ? listFeedback(filters) : allRequest,
  ]);
  const accounts = [
    ...new Map(all.map(({ account }) => [account.id, account])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const tags = [...new Set(all.flatMap(({ tags }) => tags))].sort();
  const stats = feedbackStats(items);
  const generatedAt = new Date();
  const digest = generateFeedbackDigestMarkdown(items, filters, generatedAt);
  const metrics = [
    { label: "Open feedback", value: stats.open, icon: MessageSquare },
    { label: "Affected accounts", value: stats.accounts, icon: Layers3 },
    { label: "Urgent · P0/P1", value: stats.urgent, icon: Flag },
    { label: "Unlinked to tracker", value: stats.unlinked, icon: Link2Off },
  ];
  const selectFilters = [
    {
      key: "status",
      label: "Status",
      choices: askStatuses.map((value) => [value, value]),
    },
    {
      key: "priority",
      label: "Priority",
      choices: askPriorities.map((value) => [value, value]),
    },
    {
      key: "accountId",
      label: "Account",
      choices: accounts.map(({ id, name }) => [id, name]),
    },
    { key: "tag", label: "Theme", choices: tags.map((tag) => [tag, tag]) },
    {
      key: "linked",
      label: "Issue link",
      choices: Object.entries(issueLinkOptions),
    },
  ] as const;

  return (
    <>
      <WorkspaceHeading
        title="Product Feedback"
        description="Bring recurring customer asks and field context back to the product team."
      />
      <dl className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon }) => (
          <Card
            key={label}
            className="flex flex-col-reverse gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                {label}
              </dt>
              <dd className="mt-0.5 font-display text-2xl font-semibold tracking-tight tabular-nums">
                {value}
              </dd>
            </div>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-primary">
              <Icon aria-hidden className="size-4" />
            </span>
          </Card>
        ))}
      </dl>
      <Card className="mt-5 p-4">
        <form
          key={JSON.stringify(filters)}
          method="get"
          action="/feedback"
          className="flex flex-wrap items-end gap-3"
        >
          {selectFilters.map(({ key, label, choices }) => (
            <label key={key} className="min-w-26 flex-1 text-xs font-semibold">
              {label}
              <select
                className={input}
                name={key}
                defaultValue={filters[key] ?? ""}
              >
                <option value="">All</option>
                {filters[key] &&
                  !choices.some(([value]) => value === filters[key]) && (
                    <option value={filters[key]}>Unavailable</option>
                  )}
                {choices.map(([value, title]) => (
                  <option key={value} value={value}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="submit"
            className="min-h-9 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:brightness-110"
          >
            Apply filters
          </button>
          {filtered && (
            <Link
              href="/feedback"
              className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
            >
              Clear filters
            </Link>
          )}
        </form>
      </Card>
      <section aria-labelledby="feedback-title" className="my-5">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-4 py-3">
            <h2
              id="feedback-title"
              className="font-display text-lg font-semibold"
            >
              Feedback asks
            </h2>
            <Badge variant="outline" className="bg-card">
              {items.length} {items.length === 1 ? "ask" : "asks"}
            </Badge>
          </div>
          {items.length ? (
            <ul className="divide-y divide-border">
              {items.map((item) => {
                const issue = accountLinkOut(item.externalUrl);
                const askPath = item.deployment
                  ? `/deployments/${item.deployment.id}`
                  : `/accounts/${item.account.id}`;
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold wrap-anywhere">
                          <Link
                            className={recordLink}
                            href={`${askPath}?tab=asks#ask-${item.id}`}
                          >
                            {item.title}
                          </Link>
                        </h3>
                        <Badge variant={priorityVariants[item.priority]}>
                          {item.priority}
                        </Badge>
                        <Badge variant={statusVariants[item.status]}>
                          {item.status}
                        </Badge>
                        <Badge variant="outline">{item.kind}</Badge>
                      </div>
                      {item.description?.trim() && (
                        <div className="space-y-2 text-sm wrap-anywhere text-muted-foreground [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:whitespace-pre-wrap [&_ul]:list-disc [&_ul]:pl-5">
                          <Markdown
                            disallowedElements={["img"]}
                            urlTransform={accountMarkdownUrl}
                          >
                            {item.description}
                          </Markdown>
                        </div>
                      )}
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <Link
                          className={recordLink}
                          href={`/accounts/${item.account.id}`}
                        >
                          {item.account.name}
                        </Link>
                        <span>· {item.account.tier}</span>
                        {item.deployment && (
                          <Link
                            className={recordLink}
                            href={`/deployments/${item.deployment.id}`}
                          >
                            {item.deployment.title}
                          </Link>
                        )}
                        <span>· FDE: {item.ownerName}</span>
                        <span>· Waiting on {item.waitingOn}</span>
                      </p>
                      {!!item.tags.length && (
                        <div className="flex flex-wrap gap-1.5">
                          {item.tags.map((tag) => (
                            <Badge key={tag} variant="secondary">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    {issue ? (
                      <a
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border px-2 text-xs font-semibold text-primary hover:bg-secondary"
                        href={issue}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {trackerLabel(issue)}{" "}
                        <ArrowUpRight aria-hidden className="size-3.5" />
                      </a>
                    ) : (
                      <Badge variant="outline">Unlinked</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              {filtered
                ? "No feedback matches these filters."
                : "No product feedback yet. Log a Product Feedback ask from an account or deployment."}
            </p>
          )}
        </Card>
      </section>
      <DigestActions
        key={JSON.stringify(filters)}
        markdown={digest}
        generatedDate={generatedAt.toISOString().slice(0, 10)}
      />
    </>
  );
}
