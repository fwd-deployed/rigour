import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  sql,
} from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  activities,
  asks,
  calendarEvents,
  contacts,
  contextChunks,
  deployments,
  useCases,
} from "@/db/schema";

export type BriefItem = { text: string; url?: string };
export type Brief = {
  title: string;
  sections: { heading: string; items: BriefItem[] }[];
};

const dayMs = 24 * 60 * 60 * 1000;
const closed = ["Done", "Won't Do"] as const;
const limit = 5;

const day = (date: Date) => date.toISOString().slice(0, 10);
const clip = (text: string, length = 200) =>
  text.length > length ? `${text.slice(0, length)}…` : text;

export function countdown(target: string | null, now: Date) {
  if (!target) return "no go-live date";
  const days = Math.round((Date.parse(target) - Date.parse(day(now))) / dayMs);
  const when =
    days === 0
      ? "today"
      : days > 0
        ? `in ${days} days`
        : `${-days} days overdue`;
  return `go-live ${target} (${when})`;
}

/** Undefined when the event is unknown or its account is archived. */
export async function preCallBrief(
  eventId: string,
  now = new Date(),
): Promise<Brief | undefined> {
  return withActiveWorkspaceDb(async (db) => {
    const [row] = await db
      .select({ event: calendarEvents, account: accounts })
      .from(calendarEvents)
      .innerJoin(accounts, eq(calendarEvents.accountId, accounts.id))
      .where(and(eq(calendarEvents.id, eventId), isNull(accounts.archivedAt)));
    if (!row) return undefined;
    const { event, account } = row;

    const [people, projects, topology, open, followUps, threads] =
      await Promise.all([
        db.select().from(contacts).where(eq(contacts.accountId, account.id)),
        db.select().from(useCases).where(eq(useCases.accountId, account.id)),
        db
          .select()
          .from(deployments)
          .where(eq(deployments.accountId, account.id)),
        db
          .select()
          .from(asks)
          .where(
            and(
              eq(asks.accountId, account.id),
              notInArray(asks.status, [...closed]),
            ),
          )
          .orderBy(asc(asks.priority), desc(asks.updatedAt)),
        db
          .select()
          .from(activities)
          .where(
            and(
              eq(activities.accountId, account.id),
              eq(activities.kind, "Follow-up"),
              isNull(activities.completedAt),
            ),
          )
          .orderBy(sql`${activities.dueAt} asc nulls last`),
        db
          .select({
            content: contextChunks.content,
            url: contextChunks.sourceUrl,
          })
          .from(contextChunks)
          .where(
            and(
              eq(contextChunks.accountId, account.id),
              eq(contextChunks.source, "slack"),
            ),
          )
          // Newest thread first, by the timestamp in "channel:ts".
          .orderBy(
            sql`split_part(${contextChunks.sourceId}, ':', 2) desc`,
            desc(contextChunks.chunkIndex),
          )
          .limit(20),
      ]);

    const matched = projects.filter(({ id }) => id === event.useCaseId);
    const covered = matched.length
      ? matched
      : projects.filter(({ stage }) => !["Handover", "Paused"].includes(stage));
    const hosted = topology.filter(
      ({ id }) =>
        !matched.length || covered.some((item) => item.deploymentId === id),
    );
    const relevant = <T extends { useCaseId: string | null }>(rows: T[]) =>
      rows.filter(
        (item) =>
          !matched.length ||
          !item.useCaseId ||
          item.useCaseId === event.useCaseId,
      );
    const blockers = relevant(open).filter(
      (ask) => ask.kind === "Blocker" || ask.status === "Blocked",
    );
    const asksUrl = `/accounts/${account.id}?tab=asks`;

    const attendees = event.attendeeEmails.map((email): BriefItem => {
      const person = people.find((item) => item.email?.toLowerCase() === email);
      return {
        text: person
          ? `${person.name} — ${[person.persona, person.roleTitle].filter(Boolean).join(", ")}`
          : email,
      };
    });

    const highlights: BriefItem[] = [];
    const seen = new Set<string>();
    for (const thread of threads) {
      const key = thread.url ?? thread.content;
      if (seen.has(key)) continue;
      seen.add(key);
      highlights.push({
        text: clip(thread.content.trim().split("\n").at(-1)!),
        url: thread.url ?? undefined,
      });
      if (highlights.length === limit) break;
    }

    const project = covered[0];
    const followUp = relevant(followUps)[0];
    const other = relevant(open).find((ask) => !blockers.includes(ask));
    const agenda = [
      ...blockers.map(
        (ask) => `Unblock "${ask.title}" (waiting on ${ask.waitingOn})`,
      ),
      followUp && `Close the follow-up: ${clip(followUp.summary, 120)}`,
      other && `Review ${other.priority} ask "${other.title}"`,
      project?.targetGoLiveDate &&
        `Confirm the plan for ${project.title}: ${countdown(project.targetGoLiveDate, now)}`,
      project?.successCriteria &&
        `Check progress on success criteria: ${clip(project.successCriteria, 120)}`,
      "Agree next steps and owners",
      "Ask about new requirements or risks",
      "Confirm the next check-in",
    ]
      .filter((item): item is string => Boolean(item))
      .slice(0, 3);

    const sections: Brief["sections"] = [
      { heading: "Attendees", items: attendees },
      {
        heading: "Use case",
        items: covered.map((item) => ({
          text: `${item.title} — ${item.stage}, ${countdown(item.targetGoLiveDate, now)}`,
          url: `/use-cases/${item.id}`,
        })),
      },
      {
        heading: "Deployment topology",
        items: hosted.map((item) => ({
          text: [
            `${item.name} (${item.deploymentType}, ${item.environment}, ${item.status})`,
            [item.cloudProvider, item.region].filter(Boolean).join(" "),
            item.networkingStack && `Networking: ${item.networkingStack}`,
            item.connectors.length &&
              `Connectors: ${item.connectors.map((link) => `${link.name} (${link.kind}, ${link.status})`).join("; ")}`,
          ]
            .filter(Boolean)
            .map((part) => String(part).replace(/[.\s]+$/, ""))
            .join(". "),
          url: `/deployments/${item.id}`,
        })),
      },
      {
        heading: "Open blockers",
        items: blockers.map((ask) => ({
          text: `${ask.priority} ${ask.title} — waiting on ${ask.waitingOn}`,
          url: asksUrl,
        })),
      },
      { heading: "Recent Slack context", items: highlights },
      { heading: "Suggested agenda", items: agenda.map((text) => ({ text })) },
    ];
    return {
      title: `Pre-call brief: ${event.title} — ${account.name}, ${event.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
      sections,
    };
  });
}

export async function triageBrief(now = new Date()): Promise<Brief> {
  return withActiveWorkspaceDb(async (db) => {
    const active = isNull(accounts.archivedAt);
    const projects = await db
      .select({ useCase: useCases, account: accounts })
      .from(useCases)
      .innerJoin(accounts, eq(useCases.accountId, accounts.id))
      .where(and(active, notInArray(useCases.stage, ["Handover", "Paused"])));
    const ids = db.select({ id: accounts.id }).from(accounts).where(active);
    const [open, overdue, quiet, feedback] = await Promise.all([
      db
        .select()
        .from(asks)
        .where(
          and(
            inArray(asks.accountId, ids),
            notInArray(asks.status, [...closed]),
          ),
        ),
      db
        .select({
          summary: activities.summary,
          dueAt: activities.dueAt,
          accountId: accounts.id,
          account: accounts.name,
        })
        .from(activities)
        .innerJoin(accounts, eq(activities.accountId, accounts.id))
        .where(
          and(
            active,
            eq(activities.kind, "Follow-up"),
            isNull(activities.completedAt),
            sql`${activities.dueAt} < ${now.toISOString()}::timestamptz`,
          ),
        )
        .orderBy(asc(activities.dueAt)),
      db.select().from(accounts).where(active),
      db
        .select({ createdAt: asks.createdAt, tags: asks.tags })
        .from(asks)
        .where(
          and(inArray(asks.accountId, ids), eq(asks.kind, "Product Feedback")),
        ),
    ]);

    const risks = projects
      .map(({ useCase, account }) => {
        const blockers = open.filter(
          (ask) =>
            ask.useCaseId === useCase.id &&
            (ask.kind === "Blocker" || ask.status === "Blocked"),
        ).length;
        const days = useCase.targetGoLiveDate
          ? (Date.parse(useCase.targetGoLiveDate) - Date.parse(day(now))) /
            dayMs
          : Infinity;
        const due = useCase.stage !== "Live" && days <= 30;
        const reasons = [
          blockers && `${blockers} open blocker${blockers > 1 ? "s" : ""}`,
          due && countdown(useCase.targetGoLiveDate, now),
          account.health !== "Green" && `account health ${account.health}`,
        ].filter(Boolean);
        return {
          score:
            blockers * 3 +
            (due ? (days < 0 ? 4 : 2) : 0) +
            (account.health === "Red"
              ? 3
              : account.health === "Yellow"
                ? 1
                : 0),
          item: {
            text: `${useCase.title} (${account.name}): ${reasons.join(", ")}`,
            url: `/use-cases/${useCase.id}`,
          },
        };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    // Crossed the 7-day quiet threshold within the past week.
    const newlyQuiet = quiet.filter(({ id, lastActivityAt }) => {
      if (!lastActivityAt || !projects.some((row) => row.account.id === id))
        return false;
      const age = +now - +lastActivityAt;
      return age > 7 * dayMs && age <= 14 * dayMs;
    });

    const within = (from: number, to: number) =>
      feedback.filter(({ createdAt }) => {
        const age = +now - +createdAt;
        return age >= from * dayMs && age < to * dayMs;
      });
    const current = within(0, 7);
    const previous = within(7, 14);
    const tags = new Map<string, number>();
    for (const tag of current.flatMap((item) => item.tags))
      tags.set(tag, (tags.get(tag) ?? 0) + 1);

    return {
      title: `Monday triage — ${day(now)}`,
      sections: [
        { heading: "At-risk use cases", items: risks.map(({ item }) => item) },
        {
          heading: "Newly quiet accounts",
          items: newlyQuiet.map((account) => ({
            text: `${account.name}: last activity ${day(account.lastActivityAt!)}`,
            url: `/accounts/${account.id}`,
          })),
        },
        {
          heading: "Overdue follow-ups",
          items: overdue.map((item) => ({
            text: `${item.account}: ${clip(item.summary)} (due ${day(item.dueAt!)})`,
            url: `/accounts/${item.accountId}?tab=activity`,
          })),
        },
        {
          heading: "Product feedback",
          items: [
            {
              text: `${current.length} new in the last 7 days, ${previous.length} in the 7 days before`,
              url: "/feedback",
            },
            ...[...tags]
              .sort((a, b) => b[1] - a[1])
              .slice(0, limit)
              .map(([tag, count]) => ({ text: `${tag}: ${count} this week` })),
          ],
        },
      ],
    };
  });
}
