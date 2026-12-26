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
import { HealthStatus } from "@/components/accounts/account-display";
import {
  DeploymentLink,
  GoLiveDate,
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
const metadata = `flex flex-wrap items-center gap-x-4 gap-y-1 ${muted}`;
const button =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-secondary";
const priorities = { P0: "danger", P1: "warning" } as const;
const dueDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const queues = [
  {
    id: "followups",
    title: "Overdue & upcoming follow-ups",
    icon: AlarmClock,
    empty: "No open follow-ups.",
  },
  {
    id: "blockers",
    title: "Active blockers",
    icon: Flag,
    empty: "No active blockers.",
  },
  {
    id: "quietAccounts",
    title: "Quiet accounts",
    icon: MoonStar,
    empty: "No quiet accounts with active deployments.",
  },
  {
    id: "goLives",
    title: "Upcoming go-lives",
    icon: CalendarDays,
    empty: "No active deployments with a go-live date.",
  },
] as const;

function Queue({
  queue,
  count,
  monitoring = false,
  children,
}: {
  queue: (typeof queues)[number];
  count: number;
  monitoring?: boolean;
  children: ReactNode;
}) {
  const { id, title, icon: Icon, empty } = queue;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4">
      <Card className="overflow-hidden">
        <div
          className={`flex items-center gap-3 border-b border-border px-4 py-3 ${monitoring ? "" : "bg-secondary/60"}`}
        >
          <span
            className={`grid shrink-0 place-items-center text-primary ${monitoring ? "size-6" : "size-8 rounded-md border border-border bg-card"}`}
          >
            <Icon aria-hidden className="size-4" />
          </span>
          <h3
            id={`${id}-title`}
            className={`flex-1 font-display font-semibold ${monitoring ? "text-sm" : "text-base"}`}
          >
            {title}
          </h3>
          <span className={muted}>{count}</span>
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

function QueueGroup({
  title,
  description,
  count,
  monitoring = false,
  children,
}: {
  title: string;
  description: string;
  count: number;
  monitoring?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`min-w-0 space-y-3 ${monitoring ? "rounded-xl border border-border bg-secondary/35 p-3" : ""}`}
    >
      <header>
        <div className="flex items-baseline justify-between gap-3">
          <h2
            className={`font-display font-semibold ${monitoring ? "text-sm" : "text-lg"}`}
          >
            {title}
          </h2>
          <span className={muted}>
            {count} {count === 1 ? "item" : "items"}
          </span>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </header>
      {children}
    </div>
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
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">
            Command Center
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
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
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <QueueGroup
          title="Action required"
          description="Follow-ups to close and blockers to resolve."
          count={counts.followups + counts.blockers}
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
                  <p className={muted}>
                    <AccountLink account={item.account} />
                  </p>
                  <div className={metadata}>
                    {item.overdue && <Badge variant="danger">Overdue</Badge>}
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
                  <div className={metadata}>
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
                  <div className={metadata}>
                    {item.priority === "P2" ? (
                      <span>P2</span>
                    ) : (
                      <Badge variant={priorities[item.priority]}>
                        {item.priority}
                      </Badge>
                    )}
                    <span>Waiting on {item.waitingOn}</span>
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
        </QueueGroup>
        <QueueGroup
          title="Watchlist"
          description="Account activity and go-live dates to monitor."
          count={counts.quietAccounts + counts.goLives}
          monitoring
        >
          <Queue queue={queues[2]} count={counts.quietAccounts} monitoring>
            {quietAccounts.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm font-semibold break-words">
                    <AccountLink account={item} />
                  </p>
                  <div className={metadata}>
                    <HealthStatus health={item.health} />
                    <span>{item.tier}</span>
                  </div>
                  <p className={metadata}>
                    <span>
                      {describeActivity(item.lastActivityAt, +data.now).label}
                    </span>
                    <span>FDE: {item.owner}</span>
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
          <Queue queue={queues[3]} count={counts.goLives} monitoring>
            {goLives.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm">
                    <DeploymentLink id={item.id} title={item.title} />
                  </p>
                  <p className={metadata}>
                    <AccountLink account={item.account} />
                    <span>FDE: {item.owner}</span>
                  </p>
                  <div className={muted}>
                    <GoLiveDate
                      date={item.targetGoLiveDate}
                      now={data.now}
                      showHorizon
                      stage={item.stage}
                    />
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
