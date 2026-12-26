"use client";

import { Check, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Ask } from "@/db/schema";
import { accountLinkOut, accountMarkdownUrl } from "@/lib/accounts";
import {
  askFormFields,
  askKinds,
  askPriorities,
  askStatuses,
  askWaitingOnOptions,
  type AskFilters,
} from "@/lib/asks";

const input =
  "min-h-9 w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-normal";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-50";
const priorityVariants = {
  P0: "danger",
  P1: "warning",
} as const;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm font-semibold">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Options({
  name,
  value,
  options,
}: {
  name: string;
  value?: string;
  options: readonly string[];
}) {
  return (
    <select className={input} name={name} defaultValue={value ?? ""}>
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );
}

type Mode = { type: "create" } | { type: "edit" | "delete"; ask: Ask };

export function AsksPanel({
  asks,
  accountId,
  deploymentId,
  deployments,
  filters,
  toolbar,
}: {
  asks: Ask[];
  accountId: string;
  deploymentId?: string;
  deployments: { id: string; title: string }[];
  filters: AskFilters;
  toolbar: ReactNode;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const filtered = Object.values(filters).some(Boolean);
  const editing = mode?.type === "edit" ? mode.ask : undefined;

  function open(next: Mode) {
    flushSync(() => {
      setMode(next);
      setError("");
    });
    dialog.current?.showModal();
  }

  async function mutate(method: string, id?: string, body?: object) {
    setPending(true);
    setError("");
    try {
      const response = await fetch(id ? `/api/asks/${id}` : "/api/asks", {
        method,
        ...(body
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {}),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? "Could not save the ask.");
      }
      dialog.current?.close();
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the ask.",
      );
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode || pending) return;
    if (mode.type === "delete") {
      void mutate("DELETE", mode.ask.id);
      return;
    }
    const fields = askFormFields(new FormData(event.currentTarget), editing);
    if (editing) {
      if (Object.keys(fields).length) void mutate("PATCH", editing.id, fields);
      else dialog.current?.close();
    } else {
      void mutate("POST", undefined, {
        ...fields,
        accountId,
        ...(deploymentId ? { deploymentId } : {}),
      });
    }
  }

  return (
    <section className="mt-5" aria-label="Asks">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {toolbar}
        <button
          type="button"
          className={primary}
          onClick={() => open({ type: "create" })}
          disabled={pending}
        >
          <Plus aria-hidden className="size-4" /> New ask
        </button>
      </div>
      <Card className="overflow-hidden">
        {!mode && error && (
          <p role="alert" className="px-5 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {asks.length ? (
          <ul className="divide-y divide-border">
            {asks.map((ask) => {
              const href = accountLinkOut(ask.externalUrl);
              const deployment = deployments.find(
                ({ id }) => ask.deploymentId === id,
              );
              const priorityVariant =
                ask.priority === "P2"
                  ? "outline"
                  : ask.status !== "Done" && ask.status !== "Won't Do"
                    ? priorityVariants[ask.priority]
                    : undefined;
              return (
                <li
                  id={`ask-${ask.id}`}
                  key={ask.id}
                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 basis-56 space-y-1.5">
                    <h3 className="font-semibold break-words">{ask.title}</h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {priorityVariant && (
                        <Badge variant={priorityVariant}>{ask.priority}</Badge>
                      )}
                      <span>{ask.kind}</span>
                      {!priorityVariant && <span>{ask.priority}</span>}
                      <span>Waiting on {ask.waitingOn}</span>
                      <span>{ask.status}</span>
                      {deployment && (
                        <Link
                          href={`/deployments/${deployment.id}?tab=asks`}
                          className="hover:underline"
                        >
                          {deployment.title}
                        </Link>
                      )}
                      {ask.tags.length > 0 && (
                        <span className="wrap-anywhere">
                          {ask.tags.map((tag) => `#${tag}`).join(" ")}
                        </span>
                      )}
                    </div>
                    {ask.description && (
                      <div className="space-y-2 text-sm break-words text-muted-foreground [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
                        <Markdown
                          disallowedElements={["img"]}
                          urlTransform={accountMarkdownUrl}
                        >
                          {ask.description}
                        </Markdown>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={secondary}
                      >
                        <ExternalLink aria-hidden className="size-4" /> External
                        link
                      </a>
                    )}
                    {ask.status !== "Done" && (
                      <button
                        type="button"
                        disabled={pending}
                        aria-label={`Resolve ${ask.title}`}
                        className={secondary}
                        onClick={() =>
                          void mutate("PATCH", ask.id, { status: "Done" })
                        }
                      >
                        <Check aria-hidden className="size-4" /> Resolve
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Edit ${ask.title}`}
                      className={secondary}
                      onClick={() => open({ type: "edit", ask })}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Delete ${ask.title}`}
                      className={secondary}
                      onClick={() => open({ type: "delete", ask })}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-5 text-sm text-muted-foreground">
            {filtered ? "No asks match these filters." : "No asks yet."}
          </p>
        )}
      </Card>
      <dialog
        ref={dialog}
        aria-labelledby="ask-dialog-heading"
        onClose={() => {
          setMode(undefined);
          setError("");
        }}
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/40"
      >
        {mode && (
          <form className="space-y-4" onSubmit={submit}>
            <h2
              id="ask-dialog-heading"
              className="font-display text-2xl font-semibold"
            >
              {mode.type === "create"
                ? "New ask"
                : mode.type === "edit"
                  ? "Edit ask"
                  : "Delete ask"}
            </h2>
            {mode.type === "delete" ? (
              <p className="text-sm text-muted-foreground">
                Delete “{mode.ask.title}”? This cannot be undone.
              </p>
            ) : (
              <>
                <Field label="Title">
                  <input
                    className={input}
                    name="title"
                    defaultValue={editing?.title}
                    required
                    maxLength={120}
                  />
                </Field>
                {!deploymentId && (
                  <Field label="Deployment (optional)">
                    <select
                      className={input}
                      name="deploymentId"
                      defaultValue={editing?.deploymentId ?? ""}
                    >
                      <option value="">No deployment</option>
                      {deployments.map(({ id, title }) => (
                        <option key={id} value={id}>
                          {title}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Kind">
                    <Options
                      name="kind"
                      value={editing?.kind ?? "Delivery Task"}
                      options={askKinds}
                    />
                  </Field>
                  <Field label="Priority">
                    <Options
                      name="priority"
                      value={editing?.priority ?? "P2"}
                      options={askPriorities}
                    />
                  </Field>
                  <Field label="Waiting on">
                    <Options
                      name="waitingOn"
                      value={editing?.waitingOn ?? "FDE"}
                      options={askWaitingOnOptions}
                    />
                  </Field>
                  <Field label="Status">
                    <Options
                      name="status"
                      value={editing?.status ?? "Open"}
                      options={askStatuses}
                    />
                  </Field>
                </div>
                <Field label="Description (Markdown)">
                  <textarea
                    className={input}
                    name="description"
                    rows={3}
                    defaultValue={editing?.description ?? ""}
                    maxLength={20000}
                  />
                </Field>
                <Field label="External URL">
                  <input
                    className={input}
                    name="externalUrl"
                    type="url"
                    defaultValue={editing?.externalUrl ?? ""}
                    maxLength={2048}
                  />
                </Field>
                <Field label="Tags (comma-separated)">
                  <input
                    className={input}
                    name="tags"
                    defaultValue={editing?.tags.join(", ") ?? ""}
                  />
                </Field>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button className={primary} disabled={pending}>
                {pending
                  ? "Saving…"
                  : mode.type === "delete"
                    ? "Delete ask"
                    : "Save ask"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
