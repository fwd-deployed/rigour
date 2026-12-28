"use client";

import { type FormEvent, useState } from "react";

export function ForgotPasswordForm() {
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setWorking(true);
    setError("");
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as {
        message?: string;
        error?: string;
      };
      if (response.ok && result.message) setMessage(result.message);
      else
        setError(
          result.error ?? "Could not request a password reset. Try again.",
        );
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setWorking(false);
    }
  }

  if (message)
    return (
      <p role="status" className="mt-4 text-sm">
        {message}
      </p>
    );

  return (
    <form method="post" onSubmit={submit} className="mt-4 space-y-4 text-sm">
      <label className="block font-medium">
        Work email
        <input
          className="mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2.5 shadow-xs"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
        />
      </label>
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
        {working ? "Sending…" : "Send reset link"}
      </button>
    </form>
  );
}
