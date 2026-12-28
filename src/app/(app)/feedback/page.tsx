import {
  ArrowUpRight,
  Building2,
  CircleCheck,
  Flag,
  Layers3,
  Link2Off,
  MessageSquare,
  Tag,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import Markdown from "react-markdown";
import { DigestActions } from "@/components/feedback/digest-actions";
import { FilterToolbar } from "@/components/filter-toolbar";
import { Badge } from "@/components/ui/badge";
import { ProductFeedbackPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { TagChips } from "@/components/ui/tag-chips";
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
import { toSearchParams } from "@/lib/filter-query";
import { currentUser } from "@/lib/session";
import { tooltip } from "@/lib/tooltip";

const priorityVariants = {
  P0: "danger",
  P1: "warning",
} as const;
const recordLink = "font-medium text-link hover:underline";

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
  const query = toSearchParams(await searchParams);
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
    { label: "Open Feedback", value: stats.open, icon: MessageSquare },
    { label: "Affected Accounts", value: stats.accounts, icon: Layers3 },
    { label: "Urgent (P0/P1)", value: stats.urgent, icon: Flag },
    { label: "Unlinked to Tracker", value: stats.unlinked, icon: Link2Off },
  ];
  const facets = [
    {
      name: "status",
      label: "Status",
      icon: CircleCheck,
      value: filters.status,
      options: askStatuses.map((value) => ({ value, label: value })),
    },
    {
      name: "priority",
      label: "Priority",
      icon: Flag,
      value: filters.priority,
      options: askPriorities.map((value) => ({ value, label: value })),
    },
    {
      name: "accountId",
      label: "Account",
      icon: Building2,
      value: filters.accountId,
      options: accounts.map(({ id, name }) => ({ value: id, label: name })),
    },
    {
      name: "tag",
      label: "Theme",
      icon: Tag,
      value: filters.tag,
      options: tags.map((value) => ({ value, label: value })),
    },
    {
      name: "linked",
      label: "Issue Link",
      icon: Link2Off,
      value: filters.linked,
      options: Object.entries(issueLinkOptions).map(([value, label]) => ({
        value,
        label,
      })),
    },
  ];

  return (
    <>
      <WorkspaceHeading
        title="Product Feedback"
        description="Customer requests and recurring themes"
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
              <dd className="mt-0.5 text-2xl font-semibold tabular-nums">
                {value}
              </dd>
            </div>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-link">
              <Icon aria-hidden className="size-4" />
            </span>
          </Card>
        ))}
      </dl>
      <section aria-label="Feedback asks" className="my-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <FilterToolbar
            path="/feedback"
            query={query}
            facets={facets}
            triggerLabel="Apply filters"
          />
          <span className="text-sm text-muted-foreground">
            {items.length} {items.length === 1 ? "ask" : "asks"}
          </span>
        </div>
        <Card className="frame overflow-hidden">
          {items.length ? (
            <ul className="rows divide-y divide-border">
              {items.map((item) => {
                const issue = accountLinkOut(item.externalUrl);
                const priorityVariant =
                  item.priority !== "P2" &&
                  item.status !== "Done" &&
                  item.status !== "Won't Do"
                    ? priorityVariants[item.priority]
                    : undefined;
                const askPath = item.useCase
                  ? `/use-cases/${item.useCase.id}`
                  : `/accounts/${item.account.id}`;
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                      <h3 className="font-semibold wrap-anywhere">
                        <Link
                          className={recordLink}
                          href={`${askPath}?tab=asks#ask-${item.id}`}
                        >
                          {item.title}
                        </Link>
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {priorityVariant ? (
                          <Badge variant={priorityVariant}>
                            {item.priority}
                          </Badge>
                        ) : item.status === "Blocked" ? (
                          <Badge variant="danger">{item.status}</Badge>
                        ) : null}
                        <Link
                          className={recordLink}
                          href={`/accounts/${item.account.id}`}
                        >
                          {item.account.name}
                        </Link>
                        <span>{item.account.tier}</span>
                        {item.useCase && (
                          <Link
                            className={recordLink}
                            href={`/use-cases/${item.useCase.id}`}
                          >
                            {item.useCase.title}
                          </Link>
                        )}
                        <span>FDE: {item.ownerName}</span>
                        {!priorityVariant && <span>{item.priority}</span>}
                        {(priorityVariant || item.status !== "Blocked") && (
                          <span>{item.status}</span>
                        )}
                        <span>Waiting on {item.waitingOn}</span>
                        {!issue && <span>Unlinked</span>}
                        <TagChips tags={item.tags} />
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
                    </div>
                    {issue && (
                      <a
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border px-2 text-xs font-semibold text-link hover:bg-secondary"
                        href={issue}
                        {...tooltip(trackerLabel(issue))}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ArrowUpRight aria-hidden className="size-3.5" />
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={ProductFeedbackPixelIcon}
              title={
                filtered
                  ? "No feedback matches these filters."
                  : "No product feedback yet."
              }
              description={
                filtered
                  ? "Crickets. Remove a chip and listen again."
                  : "When a customer wishes the product did something, it shows up here."
              }
            />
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
