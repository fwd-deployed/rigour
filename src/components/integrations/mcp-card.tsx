"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { contextButton } from "@/components/context/index-button";
import { Card } from "@/components/ui/card";
import type { listApiTokens } from "@/lib/mcp/tokens";

type Tokens = Awaited<ReturnType<typeof listApiTokens>>;

const day = (date: Date) => new Date(date).toISOString().slice(0, 10);

const select =
  "mt-1 block rounded-md border border-border bg-card px-3 py-1.5 text-sm";

export function McpCard({ tokens }: { tokens: Tokens }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fresh, setFresh] = useState<{ id: string; token: string }>();

  async function send(url: string, method: string, body: object) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.refresh();
      return result;
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const created = await send("/api/settings/tokens", "POST", {
      name: fields.get("name"),
      scopes: fields.get("access") === "read" ? ["read"] : ["read", "write"],
      expiresInDays: Number(fields.get("expiresInDays")) || null,
    });
    if (!created) return;
    form.reset();
    setFresh(created);
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Coding agents (MCP)</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Let Cursor, Claude Code, or Devin read your accounts, create asks, and
        log milestones as you. Point them at <code>/api/mcp</code> on this
        workspace with an access token. A token can read every account, and a
        read-only one cannot record anything. Revoke any you no longer use.
      </p>
      <form
        onSubmit={create}
        className="mt-3 flex flex-wrap items-end gap-3 text-sm"
      >
        <label>
          Token name
          <input
            name="name"
            required
            maxLength={80}
            placeholder="Cursor on my laptop"
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm"
          />
        </label>
        <label>
          Access
          <select name="access" className={select}>
            <option value="write">Read and write</option>
            <option value="read">Read only</option>
          </select>
        </label>
        <label>
          Expires
          <select name="expiresInDays" className={select}>
            <option value="">Never</option>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In 1 year</option>
          </select>
        </label>
        <button type="submit" disabled={busy} className={contextButton}>
          Create token
        </button>
      </form>
      {fresh && (
        <div role="status" className="mt-3 text-sm">
          <p>Copy this token now. It is not shown again.</p>
          <code className="mt-1 block break-all">{fresh.token}</code>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {tokens.map((item) => (
            <li key={item.id}>
              {item.name}{" "}
              <span className="text-muted-foreground">
                created {day(item.createdAt)},{" "}
                {item.lastUsedAt
                  ? `last used ${day(item.lastUsedAt)}`
                  : "never used"}
                ,{" "}
                {item.scopes.includes("write") ? "read and write" : "read only"}
                {item.expiresAt &&
                  `, ${item.expired ? "expired" : "expires"} ${day(item.expiresAt)}`}
              </span>{" "}
              <button
                type="button"
                disabled={busy}
                className="text-link hover:underline"
                onClick={async () => {
                  if (
                    await send(`/api/settings/tokens/${item.id}`, "DELETE", {})
                  )
                    setFresh((shown) =>
                      shown?.id === item.id ? undefined : shown,
                    );
                }}
              >
                Revoke {item.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </Card>
  );
}
