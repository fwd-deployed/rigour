"use client";

import { type FormEvent, useState } from "react";
import { Card } from "@/components/ui/card";

export function CloseoutSettings({ enabled }: { enabled: boolean }) {
  const [checked, setChecked] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/settings/closeouts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ indexApprovedCloseouts: checked }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error ?? "Closeout settings could not be saved.",
        );
      }
      setSaved(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Closeout settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="mt-6 p-5">
      <h2 className="font-semibold">Call closeouts</h2>
      <form onSubmit={save} className="mt-3 space-y-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={checked}
            disabled={saving}
            onChange={(event) => {
              setChecked(event.currentTarget.checked);
              setSaved(false);
            }}
          />
          Index approved call summaries
        </label>
        <p className="text-sm text-muted-foreground">
          Make summaries approved from now on available in Context Search and
          MCP. Raw transcripts are never indexed.
        </p>
        <button
          type="submit"
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          disabled={saving}
        >
          {saving ? "Saving…" : "Save closeout settings"}
        </button>
        {saved && (
          <p role="status" className="text-sm">
            Closeout settings saved.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </Card>
  );
}
