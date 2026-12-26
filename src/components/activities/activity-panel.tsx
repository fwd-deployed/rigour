"use client";

import { ArrowUpRight, CalendarClock, Check, Clock3, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { accountMarkdownUrl } from "@/lib/accounts";
import { activityKinds } from "@/lib/activities";
import type { ActivityDetails } from "@/lib/activity-store";

const variants = {
  Call: "secondary",
  "Slack Decision": "default",
  Milestone: "success",
  Note: "outline",
  "Follow-up": "warning",
} as const;
const input =
  "min-h-9 w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-normal";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-50";
const pill =
  "inline-flex flex-wrap items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-primary hover:bg-secondary";
const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const date = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function Summary({ content }: { content: string }) {
  return (
    <div className="space-y-2 text-sm break-words [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown disallowedElements={["img"]} urlTransform={accountMarkdownUrl}>
        {content}
      </Markdown>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm font-semibold">
      <span>{label}</span>
      {children}
    </label>
  );
}

type Option = { id: string; title: string };
type Props = {
  accountId: string;
  deploymentId?: string;
  path: string;
  kind?: ActivityDetails["kind"];
  now: number;
  timeline: ActivityDetails[];
  followups: ActivityDetails[];
  deployments: Option[];
  asks: (Option & { deploymentId: string | null })[];
};

export function ActivityPanel({
  accountId,
  deploymentId,
  path,
  kind,
  now,
  timeline,
  followups,
  deployments,
  asks,
}: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [kindValue, setKindValue] = useState("Note");
  const [selectedDeployment, setSelectedDeployment] = useState(
    deploymentId ?? "",
  );
  const [logging, setLogging] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [queueError, setQueueError] = useState("");
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const openFollowups = followups.filter(({ id }) => !doneIds.includes(id));
  const availableAsks = asks.filter(
    (ask) => ask.deploymentId === (selectedDeployment || null),
  );

  async function send(method: "POST" | "PATCH", body: object, id?: string) {
    const response = await fetch(
      id ? `/api/activities/${id}` : "/api/activities",
      {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error ?? "Could not save the activity.");
    }
  }

  async function complete(id: string) {
    setQueueError("");
    setDoneIds((ids) => [...ids, id]);
    try {
      await send("PATCH", { completed: true }, id);
      router.refresh();
    } catch (cause) {
      setDoneIds((ids) => ids.filter((value) => value !== id));
      setQueueError(
        cause instanceof Error
          ? cause.message
          : "Could not mark the follow-up done.",
      );
    }
  }

  function open() {
    flushSync(() => {
      setShowForm(true);
      setFormError("");
      setKindValue("Note");
      setSelectedDeployment(deploymentId ?? "");
    });
    dialog.current?.showModal();
  }

  async function log(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (logging) return;
    const form = new FormData(event.currentTarget);
    const dueAt = form.get("dueAt");
    const occurredAt = form.get("occurredAt");
    setLogging(true);
    setFormError("");
    try {
      await send("POST", {
        accountId,
        deploymentId: selectedDeployment || null,
        askId: form.get("askId") || null,
        kind: kindValue,
        summary: form.get("summary"),
        ...(dueAt ? { dueAt } : {}),
        ...(occurredAt
          ? { occurredAt: new Date(String(occurredAt)).toISOString() }
          : {}),
      });
      dialog.current?.close();
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not log the activity.",
      );
    } finally {
      setLogging(false);
    }
  }

  return (
    <div className="mt-5 space-y-5">
      <section aria-labelledby="open-followups-heading">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/60 px-5 py-4">
            <CalendarClock aria-hidden className="size-5 text-primary" />
            <h2
              id="open-followups-heading"
              className="font-display text-lg font-semibold"
            >
              Open follow-ups
            </h2>
            <Badge variant="secondary">{openFollowups.length}</Badge>
          </div>
          {queueError && (
            <p role="alert" className="px-5 py-2 text-sm text-destructive">
              {queueError}
            </p>
          )}
          {openFollowups.length ? (
            <ul className="divide-y divide-border">
              {openFollowups.map((followup) => {
                const overdue =
                  followup.dueAt !== null && +followup.dueAt < now;
                return (
                  <li
                    key={followup.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0 flex-1 basis-56 space-y-1.5">
                      <Summary content={followup.summary} />
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {overdue && <Badge variant="danger">Overdue</Badge>}
                        {followup.dueAt ? (
                          <time dateTime={followup.dueAt.toISOString()}>
                            Due {date.format(followup.dueAt)}
                          </time>
                        ) : (
                          <span>No due date</span>
                        )}
                      </div>
                    </div>
                    <button
                      className={secondary}
                      type="button"
                      onClick={() => void complete(followup.id)}
                    >
                      <Check aria-hidden className="size-4" /> Mark follow-up
                      done
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              No open follow-ups.
            </p>
          )}
        </Card>
      </section>

      <section aria-labelledby="activity-timeline-heading">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <h2
                id="activity-timeline-heading"
                className="flex items-center gap-2 font-display text-xl font-semibold"
              >
                <Clock3 aria-hidden className="size-5 text-primary" /> Activity
                timeline
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Calls, decisions, milestones, notes, and follow-ups.
              </p>
            </div>
            <button className={primary} type="button" onClick={open}>
              <Plus aria-hidden className="size-4" /> Log activity
            </button>
          </div>
          <form
            key={kind ?? ""}
            action={path}
            method="get"
            className="flex flex-wrap items-end gap-3 border-y border-border bg-muted/35 px-5 py-3"
          >
            <input type="hidden" name="tab" value="activity" />
            <Field label="Activity kind">
              <select className={input} name="kind" defaultValue={kind ?? ""}>
                <option value="">All kinds</option>
                {activityKinds.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </Field>
            <button className={secondary}>Apply filter</button>
            {kind && (
              <Link
                href={`${path}?tab=activity`}
                className="px-2 py-2 text-sm font-medium text-primary hover:underline"
              >
                Clear filter
              </Link>
            )}
          </form>
          {timeline.length ? (
            <ol className="divide-y divide-border">
              {timeline.map((entry) => {
                const done =
                  entry.completedAt !== null || doneIds.includes(entry.id);
                const askPath = entry.deploymentId
                  ? `/deployments/${entry.deploymentId}`
                  : `/accounts/${entry.accountId}`;
                return (
                  <li key={entry.id} className="relative flex gap-3 px-5 py-4">
                    <span
                      aria-hidden
                      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary/75 ring-4 ring-secondary"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={variants[entry.kind]}>
                          {entry.kind}
                        </Badge>
                        {done && <Badge variant="success">Done</Badge>}
                        <span className="text-xs text-muted-foreground">
                          {entry.author.name} ·{" "}
                          <time dateTime={entry.occurredAt.toISOString()}>
                            {dateTime.format(entry.occurredAt)} UTC
                          </time>
                        </span>
                      </div>
                      <Summary content={entry.summary} />
                      {(entry.deployment || entry.ask) && (
                        <div className="flex flex-wrap gap-2">
                          {entry.deployment && (
                            <Link
                              className={pill}
                              href={`/deployments/${entry.deployment.id}`}
                            >
                              Deployment: {entry.deployment.title}
                              <ArrowUpRight aria-hidden className="size-3" />
                            </Link>
                          )}
                          {entry.ask && (
                            <Link
                              className={pill}
                              href={`${askPath}?tab=asks#ask-${entry.ask.id}`}
                            >
                              Ask: {entry.ask.title}
                              <ArrowUpRight aria-hidden className="size-3" />
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="p-5 text-sm text-muted-foreground">
              {kind
                ? "No activity matches this filter."
                : "No activity logged yet."}
            </p>
          )}
        </Card>
      </section>

      <dialog
        ref={dialog}
        aria-labelledby="activity-dialog-heading"
        onClose={() => setShowForm(false)}
        onCancel={(event) => {
          if (logging) event.preventDefault();
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/40"
      >
        {showForm && (
          <form className="space-y-4" onSubmit={log}>
            <h2
              id="activity-dialog-heading"
              className="font-display text-2xl font-semibold"
            >
              Log activity
            </h2>
            <Field label="Kind">
              <select
                name="kind"
                className={input}
                value={kindValue}
                onChange={(event) => setKindValue(event.target.value)}
              >
                {activityKinds.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </Field>
            <Field label="Summary (Markdown)">
              <textarea
                required
                name="summary"
                className={input}
                maxLength={20000}
                rows={4}
              />
            </Field>
            {!deploymentId && (
              <Field label="Deployment (optional)">
                <select
                  className={input}
                  value={selectedDeployment}
                  onChange={(event) =>
                    setSelectedDeployment(event.target.value)
                  }
                >
                  <option value="">No deployment</option>
                  {deployments.map(({ id, title }) => (
                    <option value={id} key={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {availableAsks.length > 0 && (
              <Field label="Ask (optional)">
                <select name="askId" key={selectedDeployment} className={input}>
                  <option value="">No ask</option>
                  {availableAsks.map(({ id, title }) => (
                    <option value={id} key={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Occurred at (optional, local time)">
              <input
                type="datetime-local"
                name="occurredAt"
                className={input}
              />
            </Field>
            {kindValue === "Follow-up" && (
              <Field label="Due date (optional, UTC)">
                <input type="date" name="dueAt" className={input} />
              </Field>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={secondary}
                disabled={logging}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button type="submit" className={primary} disabled={logging}>
                {logging ? "Saving…" : "Save activity"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
