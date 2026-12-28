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
  connectionId,
  canManage,
  oauth,
  oauthResult,
  matched,
  health,
}: {
  canEdit: boolean;
  connectionId?: string | null;
  canManage: boolean;
  oauth: boolean;
  oauthResult?: string;
  matched: number;
  health?: SyncHealth;
}) {
  const router = useRouter();
  const [clearing, setClearing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const busy = clearing || disconnecting;
  const [message, setMessage] = useState("");

  async function remove(disconnect: boolean) {
    const setBusy = disconnect ? setDisconnecting : setClearing;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        disconnect
          ? `/api/calendar/connection/${connectionId}`
          : "/api/calendar/sync",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
        },
      );
      const result = response.status === 204 ? null : await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(
        disconnect ? "Google Calendar disconnected." : "Synced events removed.",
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
        {connectionId === null
          ? "Mock mode: reads a built-in demo feed."
          : connectionId
            ? "Connected to Google Calendar."
            : "Google Calendar is not connected."}{" "}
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
          (canEdit || (canManage && oauth)) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {canManage && oauth && (
                <a href="/api/calendar/oauth/start" className={button}>
                  {connectionId
                    ? "Reconnect Google Calendar"
                    : "Connect Google Calendar"}
                </a>
              )}
              {canManage && connectionId && (
                <button
                  type="button"
                  className={button}
                  disabled={disconnecting}
                  onClick={() => remove(true)}
                >
                  Disconnect Google Calendar
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className={button}
                  disabled={busy || syncing || !matched}
                  onClick={() => remove(false)}
                >
                  Remove synced events
                </button>
              )}
            </div>
          )
        }
      </SyncControl>
      {(message || oauthResult) && (
        <p role="status" className="mt-3 text-sm">
          {message ||
            (oauthResult === "connected"
              ? "Google Calendar connected."
              : "Google Calendar could not be connected. Try again.")}
        </p>
      )}
    </Card>
  );
}
