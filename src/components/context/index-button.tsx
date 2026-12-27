"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { IndexResult } from "@/lib/context-index/store";

export const contextButton =
  "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-semibold text-link [box-shadow:var(--bevel)] hover:bg-secondary disabled:opacity-60";

export function IndexButton({
  accountId,
  label,
}: {
  accountId?: string;
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<IndexResult["errors"]>([]);

  async function index() {
    setBusy(true);
    setMessage("");
    setErrors([]);
    try {
      const response = await fetch("/api/context/index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Indexed ${result.documents} documents.`);
      setErrors(result.errors);
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Indexing failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 text-sm">
      <button
        type="button"
        className={contextButton}
        disabled={busy}
        onClick={index}
      >
        {busy ? "Indexing…" : label}
      </button>
      {message && <p role="status">{message}</p>}
      {errors.length > 0 && (
        <ul className="space-y-1 wrap-anywhere text-muted-foreground">
          {errors.map(({ source, message }, index) => (
            <li key={index}>
              {source}: {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
