"use client";

import { type FormEvent, useState } from "react";

export function InviteAcceptForm({
  token,
  existingUser,
}: {
  token: string;
  existingUser: boolean;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const inputClass =
    "mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2.5 shadow-xs";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setWorking(true);
    try {
      const response = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, token }),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not accept this invitation. Try again.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    }
    setWorking(false);
  }

  return (
    <form method="post" onSubmit={submit} className="mt-5 space-y-4 text-sm">
      {!existingUser && (
        <>
          <label className="block font-medium">
            Full name
            <input
              className={inputClass}
              name="name"
              autoComplete="name"
              required
              maxLength={100}
            />
          </label>
          <label className="block font-medium">
            Password
            <input
              className={inputClass}
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
            />
            <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
              At least 12 characters.
            </span>
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={working}
        className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60"
      >
        {working ? "Joining…" : "Accept invitation"}
      </button>
    </form>
  );
}
