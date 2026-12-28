"use client";

import { useState } from "react";

type Item = {
  id: string;
  type: "call" | "ask" | "follow_up" | "feedback";
  body: Record<string, string | null>;
  status: "pending" | "approved" | "dismissed";
};

const button =
  "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary disabled:opacity-60";

const labels = {
  call: "Call activity",
  ask: "Ask",
  follow_up: "Follow-up",
  feedback: "Product feedback",
};

function details({ type, body }: Item) {
  if (type === "ask")
    return `${body.kind} · waiting on ${body.waitingOn} · ${body.priority}`;
  if (type === "follow_up") return `Due ${body.dueAt}`;
  return null;
}

export function ReviewQueue({
  items,
  canEdit,
}: {
  items: Item[];
  canEdit: boolean;
}) {
  const [statuses, setStatuses] = useState<Record<string, Item["status"]>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function review(id: string, action: "approve" | "dismiss") {
    setBusy(id);
    setError("");
    try {
      const response = await fetch(`/api/closeouts/items/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setStatuses((current) => ({ ...current, [id]: result.status }));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The item could not be saved.",
      );
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <ul className="mt-2 divide-y divide-border">
        {items.map((item) => {
          const status = statuses[item.id] ?? item.status;
          const title = item.body.title ?? item.body.summary;
          return (
            <li key={item.id} className="py-2 text-sm">
              <p className="text-xs font-semibold text-muted-foreground">
                {labels[item.type]}
              </p>
              <p className="whitespace-pre-line wrap-anywhere">{title}</p>
              {item.body.description && (
                <p className="whitespace-pre-line wrap-anywhere">
                  {item.body.description}
                </p>
              )}
              <p className="text-muted-foreground">{details(item)}</p>
              {canEdit && status === "pending" ? (
                <div className="mt-1 flex gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={Boolean(busy)}
                    aria-label={`Approve ${labels[item.type]}: ${title}`}
                    onClick={() => review(item.id, "approve")}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={Boolean(busy)}
                    aria-label={`Dismiss ${labels[item.type]}: ${title}`}
                    onClick={() => review(item.id, "dismiss")}
                  >
                    Dismiss
                  </button>
                </div>
              ) : (
                <p className="font-medium">
                  {status === "approved" ? "Approved" : "Dismissed"}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
