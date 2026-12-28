"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";

export function AuthForm({
  hosted,
  mode,
  desktop,
}: {
  hosted: boolean;
  mode: "login" | "signup";
  desktop?: boolean;
}) {
  const signup = mode === "signup";
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [ssoUrl, setSsoUrl] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const inputClass =
    "mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm shadow-xs placeholder:text-muted-foreground/70";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setSsoUrl("");
    setWorking(true);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      const result = (await response.json()) as {
        error?: string;
        verificationRequired?: boolean;
        verificationEmailSent?: boolean;
        signInUrl?: string;
      };
      if (!signup && response.status === 403 && result.signInUrl) {
        setSsoUrl(result.signInUrl);
        setError(result.error ?? "Single sign-on is required.");
      } else if (
        hosted &&
        (result.verificationRequired || (!signup && response.status === 403))
      ) {
        setVerificationEmail(String(data.get("email")));
        if (result.verificationEmailSent === false)
          setError(
            "Your account was created, but we couldn’t send the verification email. Wait a minute, then request a new link.",
          );
      } else if (response.ok) {
        window.location.replace(
          !signup && desktop ? "/api/auth/desktop/start" : "/",
        );
        return;
      } else {
        setError(result.error ?? "Could not continue. Try again.");
      }
    } catch {
      setError("Could not reach the workspace. Try again.");
    }
    setWorking(false);
  }

  async function resend() {
    setWorking(true);
    setError("");
    setResendMessage("");
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: verificationEmail }),
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        setError(
          result.error ?? "Could not resend the verification email. Try again.",
        );
        return;
      }
      setResendMessage(
        "If this address needs verification and a link hasn’t been sent in the last minute, we’ll send a new link.",
      );
    } catch {
      setError("Could not resend the verification email. Try again.");
    } finally {
      setWorking(false);
    }
  }

  if (verificationEmail)
    return (
      <div className="mt-7 space-y-4 rounded-lg border border-border bg-muted p-4 text-sm">
        <h2 className="text-lg font-semibold">Check your email</h2>
        <p>
          Verify {verificationEmail} before signing in. Check your spam folder
          if you don’t see the link.
        </p>
        <button
          type="button"
          onClick={resend}
          disabled={working}
          className="font-semibold text-link underline underline-offset-4 disabled:opacity-60"
        >
          Resend verification email
        </button>
        {resendMessage && <p role="status">{resendMessage}</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {!signup && (
          <button
            type="button"
            className="block font-semibold text-link underline underline-offset-4"
            onClick={() => {
              setVerificationEmail("");
              setResendMessage("");
              setError("");
            }}
            disabled={working}
          >
            Back to sign in
          </button>
        )}
      </div>
    );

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
      {signup && hosted && (
        <label className="block text-sm font-medium">
          Workspace name (optional)
          <input
            className={inputClass}
            name="workspaceName"
            autoComplete="organization"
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
      {!signup && (
        <Link
          className="inline-block text-sm font-semibold text-link underline underline-offset-4"
          href="/forgot-password"
        >
          Forgot password?
        </Link>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {ssoUrl && (
        <a
          href={ssoUrl}
          className="flex min-h-11 w-full items-center justify-center rounded-lg border border-input bg-card px-4 text-sm font-semibold shadow-xs hover:bg-muted"
        >
          Continue with single sign-on
        </a>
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
