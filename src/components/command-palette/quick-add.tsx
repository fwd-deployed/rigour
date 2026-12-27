"use client";

import { ArrowLeft, RotateCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { healthValues, tierValues } from "@/lib/accounts";
import { activityKinds } from "@/lib/activities";
import { askKinds, askPriorities, askWaitingOnOptions } from "@/lib/asks";
import { disambiguateOptions } from "@/lib/quick-add-options";
import { tooltip } from "@/lib/tooltip";

export type QuickAddKind = "activity" | "ask" | "account";
type ScopedRecord = { accountId: string; deploymentId: string | null };
export type QuickAddConfirmation = {
  message: string;
  href: string;
  linkLabel: string;
};

function recordPath({ accountId, deploymentId }: ScopedRecord) {
  return deploymentId
    ? `/deployments/${deploymentId}`
    : `/accounts/${accountId}`;
}

export const newFollowUpEvent = "rigour:new-follow-up";
export const quickAddLabels = {
  activity: "Log Activity",
  ask: "New Ask",
  account: "New Account",
} satisfies Record<QuickAddKind, string>;
const endpoints = {
  activity: "activities",
  ask: "asks",
  account: "accounts",
} as const;
const field =
  "mt-1 block min-h-9 w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
const label = "block min-w-0 text-sm font-medium";

type Options = {
  accounts: { id: string; name: string }[];
  deployments: { id: string; accountId: string; title: string }[];
};

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Could not load accounts and deployments.");
  return response.json() as Promise<T>;
}

function Select({
  name,
  title,
  choices,
  initial,
}: {
  name: string;
  title: string;
  choices: readonly string[];
  initial?: string;
}) {
  return (
    <label className={label}>
      {title}
      <select
        className={field}
        name={name}
        defaultValue={initial ?? choices[0]}
        required
      >
        {choices.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </label>
  );
}

export function QuickAdd({
  kind,
  initialActivityKind,
  onBack,
  onSaving,
  onSave,
}: {
  kind: QuickAddKind;
  initialActivityKind?: (typeof activityKinds)[number];
  onBack: () => void;
  onSaving: (saving: boolean) => void;
  onSave: (confirmation: QuickAddConfirmation) => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [optionError, setOptionError] = useState("");
  const [accountId, setAccountId] = useState("");
  const [activityKind, setActivityKind] = useState<string>(
    initialActivityKind ?? "Note",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const scoped = kind !== "account";
  const accountOptions = disambiguateOptions(
    (options?.accounts ?? []).map(({ id, name }) => ({ id, label: name })),
  );
  const deploymentOptions = disambiguateOptions(
    (options?.deployments ?? [])
      .filter((deployment) => deployment.accountId === accountId)
      .map(({ id, title }) => ({ id, label: title })),
  );

  useEffect(() => {
    first.current?.focus();
  }, []);

  useEffect(() => {
    if (!scoped) return;
    const controller = new AbortController();
    Promise.all([
      getJson<Pick<Options, "accounts">>("/api/accounts", controller.signal),
      getJson<Pick<Options, "deployments">>(
        "/api/deployments",
        controller.signal,
      ),
    ])
      .then(([accounts, deployments]) => {
        if (!controller.signal.aborted)
          setOptions({ ...accounts, ...deployments });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setOptionError("Could not load accounts and deployments.");
      });
    return () => controller.abort();
  }, [attempt, scoped]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields: Record<string, FormDataEntryValue | null> =
      Object.fromEntries(new FormData(event.currentTarget));
    if (scoped && !fields.deploymentId) fields.deploymentId = null;
    if (kind === "ask") fields.status = "Open";
    if (kind === "activity" && !fields.dueAt) delete fields.dueAt;
    setBusy(true);
    onSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/${endpoints[kind]}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const result = (await response.json()) as {
        error?: string;
        account?: { id: string };
        ask?: ScopedRecord & { id: string };
        activity?: ScopedRecord;
      };
      if (!response.ok) {
        setError(result.error ?? "Could not save. Try again.");
        return;
      }
      if (kind === "account" && result.account) {
        onSave({
          message: "Account created.",
          href: `/accounts/${result.account.id}`,
          linkLabel: "View account",
        });
      } else if (kind === "ask" && result.ask) {
        onSave({
          message: "Ask created.",
          href: `${recordPath(result.ask)}?tab=asks#ask-${result.ask.id}`,
          linkLabel: "View ask",
        });
      } else if (kind === "activity" && result.activity) {
        onSave({
          message: "Activity logged.",
          href: `${recordPath(result.activity)}?tab=activity`,
          linkLabel: "View activity",
        });
      } else {
        setError(
          "Could not confirm the save. Check the record before retrying.",
        );
      }
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      onSaving(false);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-5">
      <div className="flex items-center gap-3">
        <button
          ref={first}
          type="button"
          {...tooltip("Back", "Back to search")}
          onClick={onBack}
          disabled={busy}
          className="rounded-md p-2 text-muted-foreground hover:bg-secondary disabled:opacity-60"
        >
          <ArrowLeft aria-hidden className="size-4" />
        </button>
        <h2 className="font-display text-xl font-semibold">
          {quickAddLabels[kind]}
        </h2>
      </div>
      {scoped &&
        !options &&
        (optionError ? (
          <p role="alert" className="text-sm text-destructive">
            {optionError}{" "}
            <button
              type="button"
              {...tooltip("Retry")}
              className="inline-grid place-items-center align-middle"
              onClick={() => {
                setOptionError("");
                setAttempt((value) => value + 1);
              }}
            >
              <RotateCw aria-hidden className="size-4" />
            </button>
          </p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Loading accounts and deployments…
          </p>
        ))}
      {scoped && options && !options.accounts.length && (
        <p role="status" className="text-sm text-muted-foreground">
          Create an account before adding an activity or ask.
        </p>
      )}
      {scoped && !!options?.accounts.length && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Account
            <select
              name="accountId"
              className={field}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              required
            >
              <option value="" disabled>
                Select an account
              </option>
              {accountOptions.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Deployment
            <select
              key={accountId}
              name="deploymentId"
              className={field}
              disabled={!accountId}
            >
              <option value="">None</option>
              {deploymentOptions.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {kind === "account" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Account name
            <input name="name" className={field} required maxLength={120} />
          </label>
          <label className={label}>
            Industry
            <input name="industry" className={field} maxLength={120} />
          </label>
          <Select name="tier" title="Tier" choices={tierValues} />
          <Select name="health" title="Health" choices={healthValues} />
        </div>
      )}
      {kind === "ask" && !!options?.accounts.length && (
        <>
          <label className={label}>
            Title
            <input name="title" className={field} required maxLength={120} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select name="kind" title="Kind" choices={askKinds} />
            <Select
              name="priority"
              title="Priority"
              choices={askPriorities}
              initial="P1"
            />
            <Select
              name="waitingOn"
              title="Waiting on"
              choices={askWaitingOnOptions}
            />
          </div>
        </>
      )}
      {kind === "activity" && !!options?.accounts.length && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Kind
              <select
                name="kind"
                className={field}
                value={activityKind}
                onChange={(event) => setActivityKind(event.target.value)}
              >
                {activityKinds.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            {activityKind === "Follow-up" && (
              <label className={label}>
                Due date
                <input name="dueAt" type="date" className={field} />
              </label>
            )}
          </div>
          <label className={label}>
            Summary
            <textarea
              name="summary"
              className={field}
              rows={3}
              required
              maxLength={20000}
            />
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="rounded-md px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || (scoped && !options?.accounts.length)}
          className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:brightness-95 disabled:opacity-60"
        >
          {busy
            ? "Saving…"
            : kind === "activity"
              ? "Log activity"
              : kind === "ask"
                ? "Create ask"
                : "Create account"}
        </button>
      </div>
    </form>
  );
}
