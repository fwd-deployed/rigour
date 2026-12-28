"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import type { SyncHealth } from "@/lib/job-store";
import { SyncControl } from "./sync-control";

const button =
  "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary disabled:opacity-60";

export function CalendarCard({
  canEdit,
  mode,
  matched,
  health,
}: {
  canEdit: boolean;
  mode: "mock" | "live";
  matched: number;
  health?: SyncHealth;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function clear() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/calendar/sync", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      const result = response.status === 204 ? null : await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage("Synced events removed.");
      router.refresh();
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Calendar sync failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Google Calendar</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Matches calls in the next 14 days to accounts by attendee.{" "}
        {mode === "mock"
          ? "Mock mode: reads a built-in demo feed."
          : "Live mode: reads your Google Calendar."}{" "}
        Matched events stored: {matched}.
      </p>
      <SyncControl
        integrationKey="calendar_sync"
        initial={health}
        label="Sync calendar"
        canEdit={canEdit}
        disabled={busy}
      >
        {(syncing) =>
          canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                disabled={busy || syncing || !matched}
                onClick={clear}
              >
                Remove synced events
              </button>
            </div>
          )
        }
      </SyncControl>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
    </Card>
  );
}
