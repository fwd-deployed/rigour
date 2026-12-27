"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Draft } from "@/lib/agent/types";

const button =
  "rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-secondary disabled:opacity-60";

const labels: Record<string, string> = {
  kind: "Kind",
  priority: "Priority",
  waitingOn: "Waiting on",
  dueAt: "Due",
  description: "Details",
};

export function DraftCard({
  draft,
  onNavigate,
}: {
  draft: Draft;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const saving = useRef(false);
  const [state, setState] = useState<
    "pending" | "saving" | "saved" | "dismissed"
  >("pending");
  const [error, setError] = useState("");
  const [accountId, setAccountId] = useState(draft.body.accountId ?? "");
  const name =
    draft.type === "ask"
      ? "Ask"
      : draft.body.kind === "Follow-up"
        ? "Follow-up"
        : "Activity";
  const title = draft.body.title ?? draft.body.summary;

  async function approve() {
    if (saving.current) return;
    saving.current = true;
    setState("saving");
    setError("");
    try {
      const response = await fetch(
        draft.type === "ask" ? "/api/asks" : "/api/activities",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...draft.body, accountId }),
        },
      );
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(result.error);
      }
      setState("saved");
      router.refresh();
    } catch (cause) {
      saving.current = false;
      setState("pending");
      setError(
        (cause instanceof Error && cause.message) || "It could not be saved.",
      );
    }
  }

  if (state === "dismissed")
    return (
      <p className="text-sm text-muted-foreground">
        {name} draft dismissed. Nothing was saved.
      </p>
    );

  return (
    <section
      aria-label={`Proposed ${name}`}
      className="rounded-lg border border-border bg-background p-3 text-sm"
    >
      <p className="text-xs font-semibold text-muted-foreground">
        Proposed {name}
      </p>
      <p className="mt-1 font-medium break-words whitespace-pre-wrap">
        {title}
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {draft.accountName && (
          <>
            <dt className="text-muted-foreground">Account</dt>
            <dd>{draft.accountName}</dd>
          </>
        )}
        {draft.useCaseTitle && (
          <>
            <dt className="text-muted-foreground">Use case</dt>
            <dd>{draft.useCaseTitle}</dd>
          </>
        )}
        {Object.entries(labels).map(
          ([key, label]) =>
            draft.body[key] && (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words">{draft.body[key]}</dd>
              </div>
            ),
        )}
      </dl>
      {state === "saved" ? (
        <p role="status" className="mt-3 font-medium">
          {name} saved.{" "}
          <Link
            href={`/accounts/${accountId}?tab=${draft.type === "ask" ? "asks" : "activity"}`}
            onClick={onNavigate}
            className="text-link underline underline-offset-4"
          >
            View
          </Link>
        </p>
      ) : (
        <>
          {draft.accountOptions && (
            <label className="mt-3 flex items-center gap-2">
              Account
              <select
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                className="min-w-0 flex-1 rounded-md border border-border bg-card px-2 py-1.5"
              >
                <option value="">Choose an account</option>
                {draft.accountOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={approve}
              disabled={!accountId || state === "saving"}
              className={button}
            >
              {state === "saving" ? "Saving…" : "Approve"}
            </button>
            <button
              type="button"
              onClick={() => setState("dismissed")}
              disabled={state === "saving"}
              className={button}
            >
              Dismiss
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-destructive">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
