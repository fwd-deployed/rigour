import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, asks, deployments, users } from "@/db/schema";
import { accountLinkOut, isUuid } from "./accounts";
import { askPriorities, askStatuses } from "./asks";

export const issueLinkOptions = {
  linked: "Linked to issue",
  unlinked: "Unlinked",
} as const;
export type FeedbackFilters = {
  status?: (typeof askStatuses)[number];
  priority?: (typeof askPriorities)[number];
  accountId?: string;
  linked?: keyof typeof issueLinkOptions;
  tag?: string;
};

export function parseFeedbackFilters(params: URLSearchParams): FeedbackFilters {
  const accountId = params.get("accountId") || undefined;
  const linked = params.get("linked");
  const tag = params.get("tag") || undefined;
  return {
    status: askStatuses.find((status) => status === params.get("status")),
    priority: askPriorities.find(
      (priority) => priority === params.get("priority"),
    ),
    accountId:
      accountId && isUuid(accountId) ? accountId.toLowerCase() : undefined,
    linked: linked === "linked" || linked === "unlinked" ? linked : undefined,
    tag: tag && tag.length <= 40 && !tag.includes("\0") ? tag : undefined,
  };
}

export function listFeedback(filters: FeedbackFilters) {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .select({
      id: asks.id,
      title: asks.title,
      description: asks.description,
      kind: asks.kind,
      priority: asks.priority,
      status: asks.status,
      waitingOn: asks.waitingOn,
      externalUrl: asks.externalUrl,
      tags: asks.tags,
      createdAt: asks.createdAt,
      updatedAt: asks.updatedAt,
      account: { id: accounts.id, name: accounts.name, tier: accounts.tier },
      deployment: { id: deployments.id, title: deployments.title },
      ownerName: users.name,
    })
    .from(asks)
    .innerJoin(accounts, eq(asks.accountId, accounts.id))
    .leftJoin(deployments, eq(asks.deploymentId, deployments.id))
    .innerJoin(
      users,
      eq(
        sql`coalesce(${deployments.fdeOwnerId}, ${accounts.fdeOwnerId})`,
        users.id,
      ),
    )
    .where(
      and(
        eq(asks.kind, "Product Feedback"),
        isNull(accounts.archivedAt),
        filters.status ? eq(asks.status, filters.status) : undefined,
        filters.priority ? eq(asks.priority, filters.priority) : undefined,
        filters.accountId ? eq(asks.accountId, filters.accountId) : undefined,
        filters.linked === "linked"
          ? isNotNull(asks.externalUrl)
          : filters.linked === "unlinked"
            ? isNull(asks.externalUrl)
            : undefined,
        filters.tag ? sql`${filters.tag} = any(${asks.tags})` : undefined,
      ),
    )
    .orderBy(asc(asks.priority), desc(asks.updatedAt), asc(asks.id));
}

export type FeedbackItem = Awaited<ReturnType<typeof listFeedback>>[number];

export function feedbackStats(items: readonly FeedbackItem[]) {
  const open = items.filter(
    ({ status }) => status !== "Done" && status !== "Won't Do",
  );
  return {
    open: open.length,
    accounts: new Set(open.map(({ account }) => account.id)).size,
    urgent: open.filter(
      ({ priority }) => priority === "P0" || priority === "P1",
    ).length,
    unlinked: open.filter(({ externalUrl }) => externalUrl === null).length,
  };
}

function markdownText(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[&<>]/g, (character) =>
      character === "&" ? "&amp;" : character === "<" ? "&lt;" : "&gt;",
    )
    .replace(/[\\`*_\[\]#~|!]/g, "\\$&");
}

export function generateFeedbackDigestMarkdown(
  items: readonly FeedbackItem[],
  filters: FeedbackFilters,
  generatedAt: Date,
) {
  const account =
    filters.accountId &&
    items.find(({ account }) => account.id === filters.accountId)?.account.name;
  const selected = [
    filters.status && `Status: ${markdownText(filters.status)}`,
    filters.priority && `Priority: ${filters.priority}`,
    filters.accountId &&
      `Account: ${markdownText(account || filters.accountId)}`,
    filters.linked && `Issue link: ${issueLinkOptions[filters.linked]}`,
    filters.tag && `Theme: ${markdownText(filters.tag)}`,
  ].filter(Boolean);
  const lines = [
    "# Field-to-Product Feedback",
    "",
    `Generated: ${generatedAt.toISOString().slice(0, 10)} · ${items.length} ${items.length === 1 ? "ask" : "asks"}`,
    ...(selected.length ? ["", `Filters: ${selected.join(" · ")}`] : []),
    "",
  ];
  if (!items.length) lines.push("No feedback matches these filters.", "");
  for (const item of items) {
    const issue = accountLinkOut(item.externalUrl);
    lines.push(
      `- **${item.priority} · ${markdownText(item.title)}** — ${markdownText(item.account.name)} (${item.account.tier})`,
      `  - Status: ${item.status} · Waiting on: ${item.waitingOn} · FDE owner: ${markdownText(item.ownerName)}`,
    );
    if (item.deployment)
      lines.push(`  - Deployment: ${markdownText(item.deployment.title)}`);
    if (item.tags.length)
      lines.push(`  - Themes: ${item.tags.map(markdownText).join(", ")}`);
    if (item.description?.trim())
      lines.push(`  - Context: ${markdownText(item.description)}`);
    if (issue)
      lines.push(
        `  - [Open issue](<${issue.replace(/[<>]/g, (char) => encodeURIComponent(char))}>)`,
      );
  }
  return lines.join("\n").trimEnd() + "\n";
}
