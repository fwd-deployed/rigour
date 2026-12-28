"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/ui/card";

const button =
  "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary disabled:opacity-60";

export function CalendarCard({
  canEdit,
  mode,
  matched,
}: {
  canEdit: boolean;
  mode: "mock" | "live";
  matched: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function send(method: "POST" | "DELETE") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/calendar/sync", {
        method,
        headers: { "Content-Type": "application/json" },
      });
      const result = response.status === 204 ? null : await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(
        result
          ? `Synced ${result.events} events; ${result.matched} matched an account.`
          : "Synced events removed.",
      );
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
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => send("POST")}
          >
            Sync calendar
          </button>
          <button
            type="button"
            className={button}
            disabled={busy || !matched}
            onClick={() => send("DELETE")}
          >
            Remove synced events
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
    </Card>
  );
}
