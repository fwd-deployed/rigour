"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { SyncHealth } from "@/lib/job-store";

const stateLabel = {
  queued: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  dead_letter: "Failed",
};
const button =
  "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary disabled:opacity-60";

export function SyncControl({
  integrationKey,
  initial,
  label,
  canEdit,
  endpoint,
  disabled = false,
  children,
}: {
  integrationKey: string;
  initial?: SyncHealth;
  label: string;
  canEdit: boolean;
  endpoint?: string;
  disabled?: boolean;
  children?: (syncing: boolean) => ReactNode;
}) {
  const router = useRouter();
  const [polledHealth, setHealth] = useState<SyncHealth>();
  const health = polledHealth || initial;
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(false);
  const path = `/api/settings/sync?key=${encodeURIComponent(integrationKey)}`;
  const active =
    waiting || health?.state === "queued" || health?.state === "running";

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(path, { signal: controller.signal });
        if (response.ok) {
          const next = (await response.json()) as SyncHealth | null;
          if (next && !controller.signal.aborted) {
            setHealth(next);
            setWaiting(false);
            if (next.state === "succeeded" || next.state === "dead_letter") {
              router.refresh();
              return;
            }
          }
        }
      } catch {
        // A later poll can recover from a transient connection failure.
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, path, router]);

  async function submit() {
    setSending(true);
    setError("");
    try {
      const response = await fetch(endpoint ?? path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setWaiting(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not queue the sync.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mt-2 space-y-1 text-sm">
      <div role="status">
        <p>
          Sync status:{" "}
          {waiting
            ? "Queued"
            : health
              ? stateLabel[health.state]
              : "Not run yet"}
        </p>
        {!waiting && health?.summary && <p>{health.summary}</p>}
        {health?.lastError && (
          <p className="text-muted-foreground">
            Last error: {health.lastError}
          </p>
        )}
        {!waiting && health?.state === "queued" && health.attempts > 0 && (
          <p className="text-muted-foreground">
            Waiting to retry automatically.
          </p>
        )}
      </div>
      {canEdit && (
        <button
          type="button"
          className={button}
          disabled={disabled || active || sending}
          onClick={submit}
        >
          {health?.state === "dead_letter" && !waiting
            ? `Retry: ${label}`
            : label}
        </button>
      )}
      {children?.(active || sending)}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
