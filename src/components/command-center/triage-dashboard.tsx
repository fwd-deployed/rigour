"use client";

import {
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Flag,
  MoonStar,
  Plus,
  User,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import { UpcomingCalls } from "./upcoming-calls";
import { HealthStatus } from "@/components/accounts/account-display";
import {
  UseCaseLink,
  GoLiveDate,
} from "@/components/use-cases/use-case-display";
import { newFollowUpEvent } from "@/components/command-palette/quick-add";
import { CommandCenterPixelIcon, WatchPixelIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import {
  accountLinkOut,
  accountMarkdownUrl,
  describeActivity,
} from "@/lib/accounts";
import { goLiveHorizon } from "@/lib/use-cases";
import type { CommandCenterData, TriageScope } from "@/lib/command-center";
import { tooltip } from "@/lib/tooltip";
import { cn } from "@/lib/utils";

const link = "font-medium text-link hover:underline";
const muted = "text-xs text-muted-foreground";
const metadata = `flex flex-wrap items-center gap-x-4 gap-y-1 ${muted}`;
const button =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary";
const priorities = { P0: "danger", P1: "warning" } as const;
const dueDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const queues = [
  {
    id: "followups",
    title: "Overdue & Upcoming Follow-Ups",
    icon: AlarmClock,
    empty: "No open follow-ups.",
    hint: "You are all caught up. Go make something great.",
  },
  {
    id: "blockers",
    title: "Active Blockers",
    icon: Flag,
    empty: "No active blockers.",
    hint: "Clear skies. Nothing is stuck right now.",
  },
  {
    id: "quietAccounts",
    title: "Quiet Accounts",
    icon: MoonStar,
    empty: "No quiet accounts with active use cases.",
    hint: "Everyone has heard from you lately.",
  },
  {
    id: "goLives",
    title: "Upcoming Go-Lives",
    icon: CalendarDays,
    empty: "No active use cases with a go-live date.",
    hint: "Set a target date and the countdown starts.",
  },
] as const;

function Queue({
  queue,
  count,
  children,
}: {
  queue: (typeof queues)[number];
  count: number;
  children: ReactNode;
}) {
  const { id, title, icon: Icon, empty, hint } = queue;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-4 border-t border-border"
    >
      <div className="flex items-center gap-2.5 px-4 py-3">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <h3
          id={`${id}-title`}
          className="flex-1 font-display text-sm font-semibold"
        >
          {title}
        </h3>
        <span className={muted}>{count}</span>
      </div>
      {count ? (
        <ul className="rows divide-y divide-border border-t border-border">
          {children}
        </ul>
      ) : (
        <EmptyState
          compact
          icon={CommandCenterPixelIcon}
          title={empty}
          description={hint}
          className="border-t border-border"
        />
      )}
    </section>
  );
}

function QueueGroup({
  title,
  description,
  icon: Icon,
  primary = false,
  children,
}: {
  title: string;
  description: string;
  icon: typeof WatchPixelIcon;
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className={`min-w-0 overflow-hidden ${primary ? "frame" : ""}`}>
      <header className="px-4 py-3.5">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <Icon aria-hidden className="size-4.5 text-muted-foreground" />
          {title}
        </h2>
        <p className="ps-6.5 text-xs text-muted-foreground">{description}</p>
      </header>
      {children}
    </Card>
  );
}

function AccountLink({ account }: { account: { id: string; name: string } }) {
  return (
    <Link className={link} href={`/accounts/${account.id}`}>
      {account.name}
    </Link>
  );
}

export function TriageDashboard({
  canEdit,
  data,
  scope,
}: {
  canEdit: boolean;
  data: CommandCenterData;
  scope: TriageScope;
}) {
  const router = useRouter();
  const ScopeIcon = scope === "mine" ? User : Users;
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [errors, setErrors] = useState<
    Partial<Record<"followups" | "blockers", string>>
  >({});
  const followups = data.followups.filter(
    ({ id }) => !dismissed.includes(`followups:${id}`),
  );
  const blockers = data.blockers.filter(
    ({ id }) => !dismissed.includes(`blockers:${id}`),
  );
  const { quietAccounts, goLives } = data;
  const counts = {
    followups: followups.length,
    blockers: blockers.length,
    quietAccounts: quietAccounts.length,
    goLives: goLives.length,
  };

  const overdueFollowups = followups.filter(({ overdue }) => overdue).length;
  const criticalBlockers = blockers.filter(
    ({ priority }) => priority === "P0",
  ).length;
  const overdueGoLives = goLives.filter(
    ({ targetGoLiveDate }) =>
      targetGoLiveDate && goLiveHorizon(targetGoLiveDate, data.now).overdue,
  ).length;
  const stats = [
    { queue: queues[1], note: `${criticalBlockers} critical` },
    {
      queue: queues[0],
      label: "Open Follow-Ups",
      note: `${overdueFollowups} overdue`,
    },
    { queue: queues[2], note: "Over 7 days without a touch" },
    { queue: queues[3], note: `${overdueGoLives} overdue` },
  ];

  async function dismiss(queue: "followups" | "blockers", id: string) {
    const followup = queue === "followups";
    const key = `${queue}:${id}`;
    setDismissed((current) => [...current, key]);
    setErrors((current) => ({ ...current, [queue]: undefined }));
    try {
      const response = await fetch(
        `/api/${followup ? "activities" : "asks"}/${id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            followup ? { completed: true } : { status: "Done" },
          ),
        },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? "Could not update the queue.");
      }
      router.refresh();
    } catch (cause) {
      setDismissed((current) => current.filter((item) => item !== key));
      setErrors((current) => ({
        ...current,
        [queue]:
          cause instanceof Error
            ? cause.message
            : "Could not update the queue.",
      }));
    }
  }

  return (
    <>
      <header className="relative flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <svg
          aria-hidden
          viewBox="0 0 460 113"
          preserveAspectRatio="xMaxYMax meet"
          fill="none"
          className="pointer-events-none absolute inset-y-0 end-0 hidden h-full w-2/5 max-w-115 stroke-input opacity-50 md:block"
        >
          <path d="M31 112h156l54-54h219M198 112l65-65h197M309 112l42-42h109" />
        </svg>
        <div>
          <h1 className="font-display text-2xl font-semibold sm:text-4xl">
            Command Center
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Follow-ups, blockers, and go-lives
          </p>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          <nav aria-label="Triage scope">
            <Link
              href={scope === "mine" ? "/" : "/?scope=mine"}
              {...(scope === "mine"
                ? tooltip("All Accounts", "All")
                : tooltip("My Accounts"))}
              className={cn(
                "grid size-9 place-items-center rounded-md border",
                scope === "mine"
                  ? "border-input bg-secondary text-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <ScopeIcon aria-hidden className="size-4" />
            </Link>
          </nav>
          {canEdit && (
            <button
              type="button"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:brightness-110"
              onClick={() => window.dispatchEvent(new Event(newFollowUpEvent))}
            >
              <Plus aria-hidden className="size-4" /> New follow-up
            </button>
          )}
        </div>
      </header>
      {Object.entries(errors).map(
        ([queue, error]) =>
          error && (
            <p
              key={queue}
              role="alert"
              className="mt-3 text-sm text-destructive"
            >
              {error}
            </p>
          ),
      )}
      <ul
        aria-label="Key indicators"
        className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border [box-shadow:var(--bevel)] lg:grid-cols-4"
      >
        {stats.map(({ queue, label = queue.title, note }) => (
          <li key={queue.id} className="bg-stats">
            <a
              href={`#${queue.id}`}
              className="flex h-full flex-col gap-1 px-4 py-4 hover:bg-secondary"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {label}
              </span>
              <span className="font-display text-3xl leading-none font-semibold">
                {counts[queue.id]}
              </span>
              <span className="text-[11px] text-muted-foreground">{note}</span>
            </a>
          </li>
        ))}
      </ul>
      <UpcomingCalls calls={data.calls} />
      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <QueueGroup
          title="Triage Queue"
          description="Review by impact and due date"
          icon={CommandCenterPixelIcon}
          primary
        >
          <Queue queue={queues[0]} count={counts.followups}>
            {followups.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1 basis-48 space-y-1.5">
                  <div className="text-sm font-medium wrap-anywhere [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-4 [&_pre]:whitespace-pre-wrap [&_ul]:list-disc [&_ul]:pl-4">
                    <Markdown
                      disallowedElements={["img"]}
                      urlTransform={accountMarkdownUrl}
                    >
                      {item.summary}
                    </Markdown>
                  </div>
                  <div className={metadata}>
                    {item.overdue && <Badge variant="danger">Overdue</Badge>}
                    <AccountLink account={item.account} />
                    {item.dueAt ? (
                      <time
                        className={muted}
                        dateTime={item.dueAt.toISOString()}
                      >
                        Due {dueDate.format(item.dueAt)}
                      </time>
                    ) : (
                      <span className={muted}>No due date</span>
                    )}
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    {...tooltip("Mark Done")}
                    className={button}
                    onClick={() => void dismiss("followups", item.id)}
                  >
                    <Check aria-hidden className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </Queue>
          <Queue queue={queues[1]} count={counts.blockers}>
            {blockers.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1 basis-48 space-y-1.5">
                  <p className="text-sm font-semibold break-words">
                    {item.title}
                  </p>
                  <div className={metadata}>
                    {item.priority === "P2" ? (
                      <span>P2</span>
                    ) : (
                      <Badge variant={priorities[item.priority]}>
                        {item.priority}
                      </Badge>
                    )}
                    <AccountLink account={item.account} />
                    {item.useCase && (
                      <Link
                        className={link}
                        href={`/use-cases/${item.useCase.id}`}
                      >
                        {item.useCase.title}
                      </Link>
                    )}
                    {accountLinkOut(item.externalUrl) && (
                      <a
                        {...tooltip("External link")}
                        className={`inline-flex items-center ${link}`}
                        href={accountLinkOut(item.externalUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ArrowUpRight aria-hidden className="size-3.5" />
                      </a>
                    )}
                    <span>Waiting on {item.waitingOn}</span>
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    {...tooltip("Resolve")}
                    className={button}
                    onClick={() => void dismiss("blockers", item.id)}
                  >
                    <Check aria-hidden className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </Queue>
        </QueueGroup>
        <QueueGroup
          title="Watchlist"
          description="Quiet accounts and launch dates"
          icon={WatchPixelIcon}
        >
          <Queue queue={queues[2]} count={counts.quietAccounts}>
            {quietAccounts.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1 basis-40 space-y-1.5">
                  <p className="text-sm font-semibold break-words">
                    <AccountLink account={item} />
                  </p>
                  <div className={metadata}>
                    <HealthStatus health={item.health} />
                    <span>{item.tier}</span>
                    <span>
                      {describeActivity(item.lastActivityAt, +data.now).label}
                    </span>
                    <span>FDE: {item.owner}</span>
                  </div>
                </div>
                <Link
                  href={`/accounts/${item.id}`}
                  {...tooltip("Open account", `Open ${item.name}`)}
                  className={button}
                >
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              </li>
            ))}
          </Queue>
          <Queue queue={queues[3]} count={counts.goLives}>
            {goLives.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm">
                    <UseCaseLink id={item.id} title={item.title} />
                  </p>
                  <div className={metadata}>
                    <GoLiveDate
                      date={item.targetGoLiveDate}
                      now={data.now}
                      showHorizon
                      stage={item.stage}
                    />
                    <AccountLink account={item.account} />
                    <span>FDE: {item.owner}</span>
                  </div>
                </div>
              </li>
            ))}
          </Queue>
        </QueueGroup>
      </div>
    </>
  );
}
