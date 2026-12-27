"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { contextButton } from "@/components/context/index-button";

export function FindPatterns() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function find() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/patterns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not group.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={find}
        disabled={busy}
        className={contextButton}
      >
        {busy ? "Finding patterns…" : "Find patterns"}
      </button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
