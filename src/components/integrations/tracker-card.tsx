"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/ui/card";

export function TrackerCard({
  mode,
  trackers,
  linearConnections,
  canManageLinear,
  linearOAuth,
}: {
  mode: "mock" | "live";
  trackers: { name: string; path: string; configured: boolean }[];
  linearConnections: { id: string; organizationId: string }[];
  canManageLinear: boolean;
  linearOAuth: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function disconnect(id: string) {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/linear/connections/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error();
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Linear &amp; GitHub</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        A completed Linear issue marks linked asks in its connected workspace as
        Done. A merged GitHub pull request marks linked asks as Done.{" "}
        {mode === "mock"
          ? "Mock mode: status changes made in Rigour are only logged."
          : "Live mode: status changes made in Rigour are sent to the tracker."}
      </p>
      <dl className="mt-4 space-y-2 text-sm">
        {trackers.map(({ name, path, configured }) => (
          <div key={name} className="flex flex-wrap items-center gap-x-3">
            <dt className="font-medium">{name}</dt>
            <dd className="text-muted-foreground">
              <code>{path}</code>,{" "}
              {configured ? "webhook ready" : "webhook secret not set"}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 space-y-2 text-sm">
        {linearConnections.length ? (
          <ul className="space-y-2">
            {linearConnections.map(({ id, organizationId }) => (
              <li key={id} className="flex flex-wrap items-center gap-x-3">
                <span>Linear connected: {organizationId}</span>
                {canManageLinear && (
                  <button
                    type="button"
                    className="text-primary underline disabled:opacity-60"
                    disabled={busy}
                    onClick={() => void disconnect(id)}
                  >
                    Disconnect
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Linear is not connected.</p>
        )}
        {canManageLinear && linearOAuth && (
          <a href="/api/linear/oauth/start" className="text-primary underline">
            Connect Linear
          </a>
        )}
        {failed && (
          <p role="alert" className="text-destructive">
            Could not disconnect Linear. Try again.
          </p>
        )}
      </div>
    </Card>
  );
}
