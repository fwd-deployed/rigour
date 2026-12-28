"use client";

import { useState } from "react";

export function VerifyEmailForm({ token }: { token: string }) {
  const [working, setWorking] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");

  async function verify() {
    setWorking(true);
    setError("");
    try {
      const response = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (response.ok) {
        setVerified(true);
        window.history.replaceState(null, "", "/verify-email");
      } else {
        const result = (await response.json()) as { error?: string };
        setError(result.error ?? "Could not verify your email. Try again.");
      }
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setWorking(false);
    }
  }

  if (verified)
    return (
      <p role="status" className="mt-4 text-sm">
        Email verified. You can now sign in.
      </p>
    );
  if (!token)
    return (
      <p className="mt-4 text-sm">
        This verification link is missing a token. Sign in to request a new
        link.
      </p>
    );

  return (
    <div className="mt-4 space-y-4 text-sm">
      <p>
        Confirm your email address to finish setting up your Rigour account.
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error} Sign in to request a new link.
        </p>
      )}
      <button
        type="button"
        disabled={working}
        onClick={verify}
        className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60"
      >
        {working ? "Verifying…" : "Verify email"}
      </button>
    </div>
  );
}
