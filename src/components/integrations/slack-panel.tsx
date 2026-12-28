"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { IntegrationsPixelIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

type Workspace = {
  id: string;
  teamId: string;
  channels: { id: string; name: string; shared: boolean }[] | null;
  mappings: {
    id: string;
    name: string;
    accountId: string;
    accountName: string;
    archived: boolean;
    syncedThrough: string | null;
  }[];
};

const button =
  "inline-flex min-h-9 items-center justify-center rounded-md px-3 text-sm font-medium disabled:opacity-60";
const primary = `${button} bg-primary text-primary-foreground hover:brightness-95`;
const secondary = `${button} border border-border hover:bg-secondary`;
const input =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";

export function SlackPanel({
  workspaces,
  accounts,
  oauth,
  missing,
}: {
  workspaces: Workspace[];
  accounts: { id: string; name: string }[];
  oauth: boolean;
  missing: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", failed: false });

  async function send(
    path: string,
    method: "POST" | "DELETE",
    success: string,
    body?: object,
  ) {
    setBusy(true);
    setMessage({ text: "", failed: false });
    try {
      const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      if (response.ok) {
        setMessage({ text: success, failed: false });
        router.refresh();
        return true;
      }
      const result = (await response.json()) as { error?: string };
      setMessage({
        text: result.error ?? "The request failed.",
        failed: true,
      });
    } catch {
      setMessage({
        text: "Could not reach the workspace. Try again.",
        failed: true,
      });
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    path: string,
    success: string,
    extra?: object,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (await send(path, "POST", success, { ...fields, ...extra }))
      form.reset();
  }

  return (
    <section aria-labelledby="slack-heading">
      <Card className="p-5">
        <h2 id="slack-heading" className="font-semibold">
          Slack
        </h2>
        {missing.length > 0 && (
          <p className="mt-2 text-sm text-destructive">
            Set {missing.join(" and ")} on the server to finish setup.
          </p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          Connect your workspace, invite the Rigour app to a channel, then map
          the channel to an account.
        </p>
        {oauth && (
          <p className="mt-3">
            <a href="/api/slack/oauth/start" className={primary}>
              Add to Slack
            </a>
          </p>
        )}
        <form
          method="post"
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) =>
            submit(event, "/api/slack/connection", "Slack connected.")
          }
        >
          <label className="min-w-0 flex-1 text-sm font-medium">
            Bot token
            <input
              className={input}
              name="token"
              type="password"
              autoComplete="off"
              placeholder="xoxb-…"
              required
            />
          </label>
          <button type="submit" disabled={busy} className={secondary}>
            Connect with token
          </button>
        </form>
        {message.text && (
          <p
            role={message.failed ? "alert" : "status"}
            className={`mt-3 text-sm ${message.failed ? "text-destructive" : ""}`}
          >
            {message.text}
          </p>
        )}
      </Card>
      {workspaces.map((workspace) => (
        <Card key={workspace.id} className="mt-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">Workspace {workspace.teamId}</h3>
            <button
              type="button"
              disabled={busy}
              className={secondary}
              onClick={() => {
                if (
                  window.confirm(
                    "Disconnect this workspace? Channel mappings are removed; ingested messages are kept.",
                  )
                )
                  void send(
                    `/api/slack/connection/${workspace.id}`,
                    "DELETE",
                    "Slack disconnected.",
                  );
              }}
            >
              Disconnect
            </button>
          </div>
          {workspace.mappings.length ? (
            <ul className="mt-3 divide-y divide-border border-y border-border">
              {workspace.mappings.map((mapping) => (
                <li
                  key={mapping.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <span>
                    <span className="font-semibold">#{mapping.name}</span> →{" "}
                    {mapping.archived ? (
                      `${mapping.accountName} (archived)`
                    ) : (
                      <Link
                        href={`/accounts/${mapping.accountId}`}
                        className="text-link hover:underline"
                      >
                        {mapping.accountName}
                      </Link>
                    )}
                    <span className="ms-2 text-xs text-muted-foreground">
                      {mapping.syncedThrough
                        ? `History synced through ${mapping.syncedThrough}`
                        : "History not synced yet"}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    {!mapping.archived && (
                      <button
                        type="button"
                        disabled={busy}
                        className={secondary}
                        aria-label={`Sync #${mapping.name}`}
                        onClick={() =>
                          void send(
                            `/api/slack/channels/${mapping.id}/sync`,
                            "POST",
                            "Sync started.",
                          )
                        }
                      >
                        Sync
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      className={secondary}
                      aria-label={`Remove #${mapping.name}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove #${mapping.name}? Its ingested messages are deleted. Asks and follow-ups are kept.`,
                          )
                        )
                          void send(
                            `/api/slack/channels/${mapping.id}`,
                            "DELETE",
                            "Channel removed.",
                          );
                      }}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={IntegrationsPixelIcon}
              title="No channels mapped yet."
              description="Pick a channel below to start pulling its conversation in."
            />
          )}
          {workspace.channels ? (
            <form
              method="post"
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(event) =>
                submit(
                  event,
                  "/api/slack/channels",
                  "Channel mapped. History sync started.",
                  { connectionId: workspace.id },
                )
              }
            >
              <label className="min-w-0 flex-1 text-sm font-medium">
                Channel
                <select className={input} name="channelId" required>
                  <option value="">Select a channel</option>
                  {workspace.channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      #{channel.name}
                      {channel.shared ? " (Slack Connect)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 flex-1 text-sm font-medium">
                Account
                <select className={input} name="accountId" required>
                  <option value="">Select an account</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy} className={primary}>
                Map channel
              </button>
            </form>
          ) : (
            <p className="mt-3 text-sm text-destructive">
              Could not load channels from Slack. Check the connection and
              reload.
            </p>
          )}
        </Card>
      ))}
    </section>
  );
}
