"use client";

import { ArrowUpRight, Check, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import { Badge } from "@/components/ui/badge";
import { WatchPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { accountMarkdownUrl } from "@/lib/accounts";
import { activityKinds } from "@/lib/activities";
import type { ActivityDetails } from "@/lib/activity-store";
import { tooltip } from "@/lib/tooltip";

const input =
  "min-h-9 w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-normal";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-50";
const pill =
  "inline-flex flex-wrap items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-link hover:bg-secondary";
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
  canEdit: boolean;
  accountId: string;
  useCaseId?: string;
  toolbar: ReactNode;
  kind?: ActivityDetails["kind"];
  now: number;
  timeline: ActivityDetails[];
  followups: ActivityDetails[];
  useCases: Option[];
  asks: (Option & { useCaseId: string | null })[];
};

export function ActivityPanel({
  canEdit,
  accountId,
  useCaseId,
  toolbar,
  kind,
  now,
  timeline,
  followups,
  useCases,
  asks,
}: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [kindValue, setKindValue] = useState("Note");
  const [selectedUseCase, setSelectedUseCase] = useState(useCaseId ?? "");
  const [logging, setLogging] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [queueError, setQueueError] = useState("");
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const openFollowups = followups.filter(({ id }) => !doneIds.includes(id));
  const availableAsks = asks.filter(
    (ask) => ask.useCaseId === (selectedUseCase || null),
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
      setSelectedUseCase(useCaseId ?? "");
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
        useCaseId: selectedUseCase || null,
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
        <div className="mb-2 flex items-center gap-2">
          <h2
            id="open-followups-heading"
            className="font-display text-lg font-semibold"
          >
            Open Follow-Ups
          </h2>
          <span className="text-sm text-muted-foreground">
            {openFollowups.length}
          </span>
        </div>
        <Card className="overflow-hidden">
          {queueError && (
            <p role="alert" className="px-5 py-2 text-sm text-destructive">
              {queueError}
            </p>
          )}
          {openFollowups.length ? (
            <ul className="rows divide-y divide-border">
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
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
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
                    {canEdit && (
                      <button
                        className={secondary}
                        type="button"
                        onClick={() => void complete(followup.id)}
                        {...tooltip("Mark follow-up done")}
                      >
                        <Check aria-hidden className="size-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={WatchPixelIcon}
              title="No open follow-ups."
              description="Inbox zero, field edition. Nothing is waiting on you here."
            />
          )}
        </Card>
      </section>

      <section aria-label="Activity timeline">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {toolbar}
          {canEdit && (
            <button className={primary} type="button" onClick={open}>
              <Plus aria-hidden className="size-4" /> Log activity
            </button>
          )}
        </div>
        <Card className="overflow-hidden">
          {timeline.length ? (
            <ol className="rows divide-y divide-border">
              {timeline.map((entry) => {
                const done =
                  entry.completedAt !== null || doneIds.includes(entry.id);
                const askPath = entry.useCaseId
                  ? `/use-cases/${entry.useCaseId}`
                  : `/accounts/${entry.accountId}`;
                return (
                  <li key={entry.id} className="relative flex gap-3 px-5 py-4">
                    <span
                      aria-hidden
                      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-muted-foreground ring-4 ring-secondary"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Summary content={entry.summary} />
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>{entry.kind}</span>
                        {done && <span>Done</span>}
                        <span>{entry.author.name}</span>
                        <time dateTime={entry.occurredAt.toISOString()}>
                          {dateTime.format(entry.occurredAt)} UTC
                        </time>
                      </div>
                      {(entry.useCase || entry.ask) && (
                        <div className="flex flex-wrap gap-2">
                          {entry.useCase && (
                            <Link
                              className={pill}
                              href={`/use-cases/${entry.useCase.id}`}
                            >
                              UseCase: {entry.useCase.title}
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
            <EmptyState
              compact
              icon={WatchPixelIcon}
              title={
                kind
                  ? "No activity matches this filter."
                  : "No activity logged yet."
              }
              description="The timeline is a blank page. Calls, notes, and milestones will fill it."
            />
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
        {canEdit && showForm && (
          <form className="space-y-4" onSubmit={log}>
            <h2
              id="activity-dialog-heading"
              className="font-display text-2xl font-semibold"
            >
              Log Activity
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
            {!useCaseId && (
              <Field label="Use Case (optional)">
                <select
                  className={input}
                  value={selectedUseCase}
                  onChange={(event) => setSelectedUseCase(event.target.value)}
                >
                  <option value="">No use case</option>
                  {useCases.map(({ id, title }) => (
                    <option value={id} key={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {availableAsks.length > 0 && (
              <Field label="Ask (optional)">
                <select name="askId" key={selectedUseCase} className={input}>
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
