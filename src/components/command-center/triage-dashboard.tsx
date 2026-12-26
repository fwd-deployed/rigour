"use client";

import {
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Flag,
  MoonStar,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import { HealthBadge } from "@/components/accounts/account-display";
import {
  DeploymentLink,
  GoLiveDate,
  StageBadge,
} from "@/components/deployments/deployment-display";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  accountLinkOut,
  accountMarkdownUrl,
  describeActivity,
} from "@/lib/accounts";
import type { CommandCenterData, TriageScope } from "@/lib/command-center";

const link = "font-medium text-primary hover:underline";
const muted = "text-xs text-muted-foreground";
const button =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-secondary";
const priorities = { P0: "danger", P1: "warning", P2: "outline" } as const;
const waiting = {
  FDE: "secondary",
  Customer: "warning",
  "Core Product": "default",
} as const;
const dueDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const dayMs = 86_400_000;

const queues = [
  {
    id: "followups",
    label: "Follow-ups",
    title: "Overdue & upcoming follow-ups",
    icon: AlarmClock,
    empty: "No open follow-ups.",
  },
  {
    id: "blockers",
    label: "Blockers",
    title: "Active blockers",
    icon: Flag,
    empty: "No active blockers.",
  },
  {
    id: "quietAccounts",
    label: "Quiet accounts",
    title: "Quiet accounts",
    icon: MoonStar,
    empty: "No quiet accounts with active deployments.",
  },
  {
    id: "goLives",
    label: "Go-lives",
    title: "Upcoming go-lives",
    icon: CalendarDays,
    empty: "No active deployments with a go-live date.",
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
  const { id, title, icon: Icon, empty } = queue;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4">
      <Card className="h-full overflow-hidden">
        <div className="flex items-center gap-3 border-b border-border bg-secondary/45 px-4 py-3.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary">
            <Icon aria-hidden className="size-4" />
          </span>
          <h2
            id={`${id}-title`}
            className="flex-1 font-display text-base font-semibold tracking-tight"
          >
            {title}
          </h2>
          <Badge variant="outline" className="bg-card tabular-nums">
            {count}
          </Badge>
        </div>
        {count ? (
          <ul className="divide-y divide-border">{children}</ul>
        ) : (
          <p className="px-4 py-5 text-sm text-muted-foreground">{empty}</p>
        )}
      </Card>
    </section>
  );
}

function AccountLink({ account }: { account: { id: string; name: string } }) {
  return (
    <Link className={link} href={`/accounts/${account.id}`}>
      {account.name}
    </Link>
  );
}

function targetLabel(target: string, today: string) {
  const days = (Date.parse(target) - Date.parse(today)) / dayMs;
  if (days === 0) return { text: "Due today", variant: "warning" } as const;
  const absolute = Math.abs(days);
  const duration = `${absolute} ${absolute === 1 ? "day" : "days"}`;
  return days < 0
    ? ({ text: `${duration} overdue`, variant: "danger" } as const)
    : ({ text: `In ${duration}`, variant: "secondary" } as const);
}

export function TriageDashboard({
  data,
  scope,
}: {
  data: CommandCenterData;
  scope: TriageScope;
}) {
  const router = useRouter();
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
  const today = data.now.toISOString().slice(0, 10);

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
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-semibold tracking-[.16em] text-primary uppercase">
            Monday triage
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            Command Center
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            See what needs attention across customer deployments.
          </p>
        </div>
        <nav
          aria-label="Triage scope"
          className="flex items-center gap-1 rounded-lg border border-border bg-card p-1"
        >
          {[
            { value: "all", label: "All" },
            { value: "mine", label: "My Accounts" },
          ].map(({ value, label }) => (
            <Link
              key={value}
              href={value === "all" ? "/" : "/?scope=mine"}
              aria-current={scope === value ? "page" : undefined}
              className={
                scope === value
                  ? "rounded-md bg-secondary px-3 py-1.5 text-sm font-semibold text-primary"
                  : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary/60"
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <nav
        aria-label="Queue summaries"
        className="mt-5 mb-4 flex flex-wrap gap-2"
      >
        {queues.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap hover:bg-secondary"
          >
            <Icon aria-hidden className="size-3.5 text-primary" /> {label}
            <span className="rounded-full bg-secondary px-1.5 py-0.5 font-semibold text-primary tabular-nums">
              {counts[id]}
            </span>
          </a>
        ))}
      </nav>
      {Object.entries(errors).map(
        ([queue, error]) =>
          error && (
            <p
              key={queue}
              role="alert"
              className="mb-4 text-sm text-destructive"
            >
              {error}
            </p>
          ),
      )}
      <div className="grid gap-4 md:grid-cols-2">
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
                <p className={muted}>
                  <AccountLink account={item.account} />
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {item.overdue && <Badge variant="danger">Overdue</Badge>}
                  {item.dueAt ? (
                    <time className={muted} dateTime={item.dueAt.toISOString()}>
                      Due {dueDate.format(item.dueAt)}
                    </time>
                  ) : (
                    <span className={muted}>No due date</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className={button}
                onClick={() => void dismiss("followups", item.id)}
              >
                <Check aria-hidden className="size-3.5" /> Mark Done
              </button>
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
                <div className={`flex flex-wrap gap-x-2 gap-y-1 ${muted}`}>
                  <AccountLink account={item.account} />
                  {item.deployment && (
                    <Link
                      className={link}
                      href={`/deployments/${item.deployment.id}`}
                    >
                      {item.deployment.title}
                    </Link>
                  )}
                  {accountLinkOut(item.externalUrl) && (
                    <a
                      className={`inline-flex items-center gap-1 ${link}`}
                      href={accountLinkOut(item.externalUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      External link{" "}
                      <ArrowUpRight aria-hidden className="size-3" />
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant={priorities[item.priority]}>
                    {item.priority}
                  </Badge>
                  <Badge variant={waiting[item.waitingOn]}>
                    Waiting on {item.waitingOn}
                  </Badge>
                </div>
              </div>
              <button
                type="button"
                className={button}
                onClick={() => void dismiss("blockers", item.id)}
              >
                <Check aria-hidden className="size-3.5" /> Resolve
              </button>
            </li>
          ))}
        </Queue>
        <Queue queue={queues[2]} count={counts.quietAccounts}>
          {quietAccounts.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 space-y-1.5">
                <p className="text-sm font-semibold break-words">
                  <AccountLink account={item} />
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <HealthBadge health={item.health} />
                  <Badge variant="outline">{item.tier}</Badge>
                </div>
                <p className={muted}>
                  {describeActivity(item.lastActivityAt, +data.now).label} ·
                  FDE: {item.owner}
                </p>
              </div>
              <Link
                href={`/accounts/${item.id}`}
                aria-label={`Open ${item.name}`}
                className={button}
              >
                Open account <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </li>
          ))}
        </Queue>
        <Queue queue={queues[3]} count={counts.goLives}>
          {goLives.map((item) => {
            const target =
              item.targetGoLiveDate &&
              targetLabel(item.targetGoLiveDate, today);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm">
                    <DeploymentLink id={item.id} title={item.title} />
                  </p>
                  <p className={muted}>
                    <AccountLink account={item.account} /> · FDE: {item.owner}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StageBadge stage={item.stage} />
                    <span className={muted}>
                      <GoLiveDate date={item.targetGoLiveDate} />
                    </span>
                  </div>
                </div>
                {target && (
                  <Badge variant={target.variant}>{target.text}</Badge>
                )}
              </li>
            );
          })}
        </Queue>
      </div>
    </>
  );
}
