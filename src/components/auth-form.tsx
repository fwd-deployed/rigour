"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { type FormEvent, useState } from "react";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const inputClass =
    "mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm shadow-xs placeholder:text-muted-foreground/70";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setWorking(true);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not continue. Try again.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    }
    setWorking(false);
  }

  return (
    <form method="post" onSubmit={submit} className="mt-7 space-y-4">
      {signup && (
        <label className="block text-sm font-medium">
          Full name
          <input
            className={inputClass}
            name="name"
            autoComplete="name"
            placeholder="Alex Rivera"
            required
            maxLength={100}
          />
        </label>
      )}
      <label className="block text-sm font-medium">
        Work email
        <input
          className={inputClass}
          name="email"
          type="email"
          autoComplete="username"
          placeholder="you@company.com"
          required
          maxLength={254}
        />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input
          className={inputClass}
          name="password"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          required
          minLength={signup ? 12 : undefined}
          maxLength={128}
        />
        {signup && (
          <span className="mt-1.5 block text-xs font-normal text-muted-foreground">
            At least 12 characters.
          </span>
        )}
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={working}
        className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-xs hover:brightness-95 disabled:opacity-60"
      >
        {signup ? "Create workspace account" : "Sign in"}
        {working ? (
          <LoaderCircle
            aria-hidden
            className="size-4 motion-safe:animate-spin"
          />
        ) : (
          <ArrowRight aria-hidden className="size-4" />
        )}
      </button>
    </form>
  );
}
