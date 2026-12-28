"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

export function ResetPasswordForm({ token }: { token: string }) {
  const [working, setWorking] = useState(false);
  const [reset, setReset] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    setWorking(true);
    setError("");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (response.ok) {
        setReset(true);
        window.history.replaceState(null, "", "/reset-password");
      } else {
        const result = (await response.json()) as { error?: string };
        setError(result.error ?? "Could not reset your password. Try again.");
      }
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setWorking(false);
    }
  }

  if (reset)
    return (
      <p role="status" className="mt-4 text-sm">
        Password reset. You can now sign in with your new password.
      </p>
    );

  const newLink = (
    <Link
      className="font-semibold text-link underline underline-offset-4"
      href="/forgot-password"
    >
      Request a new link
    </Link>
  );
  if (!token)
    return (
      <p className="mt-4 text-sm">
        This reset link is missing a token. {newLink}.
      </p>
    );

  return (
    <form method="post" onSubmit={submit} className="mt-4 space-y-4 text-sm">
      <label className="block font-medium">
        New password
        <input
          className="mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2.5 shadow-xs"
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
      {error && (
        <p role="alert" className="text-destructive">
          {error} {newLink}.
        </p>
      )}
      <button
        type="submit"
        disabled={working}
        className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60"
      >
        {working ? "Resetting…" : "Reset password"}
      </button>
    </form>
  );
}
