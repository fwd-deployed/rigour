import type { Activity, Ask } from "@/db/schema";
import type { getAccount } from "./account-store";
import { accountLinkOut } from "./accounts";
import { askPriorities } from "./asks";
import type { DeploymentDetails } from "./deployment-store";
import {
  markdownDescription,
  markdownLink,
  markdownNote,
  markdownText,
} from "./export-markdown";

type AccountDetails = NonNullable<Awaited<ReturnType<typeof getAccount>>>;
type AccountHeader = Pick<
  AccountDetails,
  | "name"
  | "tier"
  | "health"
  | "industry"
  | "lastActivityAt"
  | "slackChannelUrl"
  | "docsUrl"
> & {
  fdeOwner: { name: string };
};
type DeploymentHeader = Pick<
  DeploymentDetails,
  "title" | "stage" | "targetGoLiveDate"
> & {
  fdeOwner: { name: string };
};
type StatusAsk = Pick<
  Ask,
  "title" | "kind" | "priority" | "status" | "waitingOn" | "externalUrl"
>;
type StatusActivity = Pick<
  Activity,
  "kind" | "summary" | "occurredAt" | "dueAt" | "completedAt"
>;
type StatusHistory = {
  asks: readonly StatusAsk[];
  followUps: readonly StatusActivity[];
  recentActivity: readonly StatusActivity[];
};
type AccountStatusData = StatusHistory & {
  account: AccountHeader;
  deployments: readonly DeploymentHeader[];
};
type DeploymentStatusData = StatusHistory & {
  account: Pick<AccountHeader, "name" | "tier" | "slackChannelUrl" | "docsUrl">;
  deployment: DeploymentHeader &
    Pick<
      DeploymentDetails,
      "successCriteria" | "complianceNotes" | "repoUrl" | "trackerUrl"
    >;
};

export const recentStatusActivityLimit = 5;

function date(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function statusExportFilename(name: string, generatedAt: Date) {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
    .replace(/-$/, "");
  return `rigour-${slug || "record"}-status-${date(generatedAt)}.md`;
}

function reportSection(title: string, rows: string[], empty: string) {
  return ["", `## ${title}`, "", ...(rows.length ? rows : [empty])];
}

function externalLink(label: string, value: string | null) {
  const url = accountLinkOut(value);
  return url ? markdownLink(label, url) : null;
}

function quickLinks(links: (string | null)[]) {
  const available = links.filter(Boolean);
  return available.length ? [`- **Links:** ${available.join(" · ")}`] : [];
}

function askRank(ask: StatusAsk) {
  const priority = askPriorities.indexOf(ask.priority);
  return ask.kind === "Blocker" || ask.status === "Blocked"
    ? priority - askPriorities.length
    : priority;
}

function historySections(
  history: StatusHistory,
  asksHeading: string,
  generatedAt: Date,
) {
  const asks = history.asks
    .filter(({ status }) => status !== "Done" && status !== "Won't Do")
    .sort((a, b) => askRank(a) - askRank(b));
  const followUps = history.followUps
    .filter(
      ({ kind, completedAt }) => kind === "Follow-up" && completedAt === null,
    )
    .sort((a, b) => {
      if (!a.dueAt || !b.dueAt) return a.dueAt ? -1 : b.dueAt ? 1 : 0;
      return a.dueAt.getTime() - b.dueAt.getTime();
    });
  const recent = [...history.recentActivity]
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    .slice(0, recentStatusActivityLimit);

  return [
    ...reportSection(
      asksHeading,
      asks.map((ask) => {
        const link = externalLink("Open issue", ask.externalUrl);
        const highlight =
          ask.kind === "Blocker" ||
          ask.status === "Blocked" ||
          ask.priority === "P0" ||
          ask.priority === "P1";
        const priority = highlight ? `**${ask.priority}**` : ask.priority;
        return `- ${priority} · ${markdownText(ask.title)} — ${ask.kind} · ${ask.status} · Waiting on ${ask.waitingOn}${link ? ` · ${link}` : ""}`;
      }),
      "No open asks.",
    ),
    ...reportSection(
      "Open Follow-Ups",
      followUps.map(({ dueAt, summary }) => {
        const due = dueAt
          ? `Due ${date(dueAt)}${dueAt < generatedAt ? " · **Overdue**" : ""}`
          : "No due date";
        return `- ${due} — ${markdownDescription(summary)}`;
      }),
      "No open follow-ups.",
    ),
    ...reportSection(
      "Recent Activity",
      recent.map(
        ({ occurredAt, kind, summary }) =>
          `- ${date(occurredAt)} · ${kind} — ${markdownDescription(summary)}`,
      ),
      "No activity recorded.",
    ),
  ];
}

export function generateAccountStatusMarkdown(
  data: AccountStatusData,
  generatedAt: Date,
) {
  const { account, deployments } = data;
  const active = deployments.filter(
    ({ stage }) => stage !== "Paused" && stage !== "Handover",
  );
  return [
    `# ${markdownText(account.name)} — Account Status`,
    "",
    `- **As of:** ${date(generatedAt)}`,
    `- **Tier:** ${account.tier} · **Health:** ${account.health}`,
    ...(account.industry?.trim()
      ? [`- **Industry:** ${markdownText(account.industry)}`]
      : []),
    `- **FDE owner:** ${markdownText(account.fdeOwner.name)}`,
    `- **Last activity:** ${account.lastActivityAt ? date(account.lastActivityAt) : "No activity recorded"}`,
    ...quickLinks([
      externalLink("Slack", account.slackChannelUrl),
      externalLink("Docs", account.docsUrl),
    ]),
    ...reportSection(
      "Active Deployments",
      active.map(
        (deployment) =>
          `- **${markdownText(deployment.title)}** — ${deployment.stage} · Go-live: ${deployment.targetGoLiveDate ?? "Not set"} · FDE: ${markdownText(deployment.fdeOwner.name)}`,
      ),
      "No active deployments.",
    ),
    ...historySections(data, "Open Blockers & High-Priority Asks", generatedAt),
    "",
  ].join("\n");
}

export function generateDeploymentStatusMarkdown(
  data: DeploymentStatusData,
  generatedAt: Date,
) {
  const { account, deployment } = data;
  const notes = [
    ["Success criteria", deployment.successCriteria],
    ["Compliance notes", deployment.complianceNotes],
  ].flatMap(([label, value]) =>
    value?.trim() ? [`### ${label}\n\n${markdownNote(value)}`] : [],
  );
  return [
    `# ${markdownText(deployment.title)} — Deployment Status`,
    "",
    `- **As of:** ${date(generatedAt)}`,
    `- **Account:** ${markdownText(account.name)} (${account.tier})`,
    `- **Stage:** ${deployment.stage}`,
    `- **FDE owner:** ${markdownText(deployment.fdeOwner.name)}`,
    `- **Target go-live:** ${deployment.targetGoLiveDate ?? "Not set"}`,
    ...quickLinks([
      externalLink("Account Slack", account.slackChannelUrl),
      externalLink("Project tracker", deployment.trackerUrl),
      externalLink("Repository", deployment.repoUrl),
      externalLink("Account docs", account.docsUrl),
    ]),
    ...(notes.length
      ? reportSection(
          "Success Criteria & Compliance Notes",
          [notes.join("\n\n")],
          "",
        )
      : []),
    ...historySections(data, "Open Blockers & Asks", generatedAt),
    "",
  ].join("\n");
}
