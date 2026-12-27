"use client";

import { Archive, Pencil, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import {
  accountFormFields,
  type AccountFields,
  type AccountOwner,
  healthValues,
  tierValues,
} from "@/lib/accounts";
import { tooltip } from "@/lib/tooltip";

type EditableAccount = AccountFields & { id: string };
type Mode = "edit" | "archive";
const fieldClass =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";

export function AccountActions({
  account: currentAccount,
  owners,
  defaultOwner,
  detail = false,
}: {
  account?: EditableAccount;
  owners: AccountOwner[];
  defaultOwner?: string;
  detail?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [initialAccount, setInitialAccount] = useState<EditableAccount>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account = mode === "edit" ? initialAccount : currentAccount;
  const title =
    mode === "archive"
      ? "Archive account?"
      : account
        ? "Edit account"
        : "New account";

  function open(next: Mode) {
    if (next === "edit") setInitialAccount(currentAccount);
    setMode(next);
    setError("");
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !mode) return;
    const fields =
      mode === "edit"
        ? accountFormFields(new FormData(event.currentTarget), initialAccount)
        : null;
    if (initialAccount && fields && Object.keys(fields).length === 0) {
      dialog.current?.close();
      return;
    }
    setBusy(true);
    setError("");
    const target = account ? `/api/accounts/${account.id}` : "/api/accounts";
    try {
      const response = await fetch(
        target,
        mode === "archive"
          ? { method: "DELETE" }
          : {
              method: account ? "PATCH" : "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(fields),
            },
      );
      if (response.ok) {
        dialog.current?.close();
        if (mode === "archive" && detail) router.replace("/accounts");
        router.refresh();
        return;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not save the account.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const button =
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {account ? (
        <>
          <button
            type="button"
            onClick={() => open("edit")}
            {...tooltip("Edit", detail ? "Edit" : `Edit ${account.name}`)}
            className={`${button} ${detail ? "border border-border bg-card hover:bg-secondary" : "px-2 text-muted-foreground hover:bg-secondary"}`}
          >
            <Pencil aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => open("archive")}
            {...tooltip(
              "Archive",
              detail ? "Archive" : `Archive ${account.name}`,
            )}
            className={`${button} ${detail ? "border border-border bg-card hover:bg-secondary" : "px-2 text-muted-foreground hover:bg-secondary"}`}
          >
            <Archive aria-hidden className="size-4" />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => open("edit")}
          className={`${button} min-h-10 bg-primary text-primary-foreground hover:brightness-95`}
        >
          <Plus aria-hidden className="size-4" /> New account
        </button>
      )}
      <dialog
        ref={dialog}
        aria-label={title}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setMode(null)}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-card text-foreground shadow-xl backdrop:bg-black/35"
      >
        {mode && (
          <form method="post" onSubmit={submit} className="p-5 sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
              <button
                type="button"
                {...tooltip("Close", "Close dialog")}
                disabled={busy}
                onClick={() => dialog.current?.close()}
                className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
              >
                <X aria-hidden className="size-4" />
              </button>
            </div>
            {mode === "archive" ? (
              <p className="text-sm text-muted-foreground">
                <strong>{account?.name}</strong> will leave the active accounts
                list. Related records won’t be deleted.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium">
                  Account name
                  <input
                    className={fieldClass}
                    name="name"
                    defaultValue={account?.name}
                    maxLength={120}
                    required
                  />
                </label>
                <label className="text-sm font-medium">
                  Domain
                  <input
                    className={fieldClass}
                    name="domain"
                    placeholder="example.com"
                    defaultValue={account?.domain ?? ""}
                    maxLength={253}
                  />
                </label>
                <label className="text-sm font-medium">
                  Industry
                  <input
                    className={fieldClass}
                    name="industry"
                    defaultValue={account?.industry ?? ""}
                    maxLength={120}
                  />
                </label>
                <label className="text-sm font-medium">
                  Tier
                  <select
                    className={fieldClass}
                    name="tier"
                    defaultValue={account?.tier ?? ""}
                    required
                  >
                    <option value="" disabled>
                      Select tier
                    </option>
                    {tierValues.map((tier) => (
                      <option key={tier}>{tier}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Health
                  <select
                    className={fieldClass}
                    name="health"
                    defaultValue={account?.health ?? "Green"}
                  >
                    {healthValues.map((health) => (
                      <option key={health}>{health}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  FDE owner
                  <select
                    className={fieldClass}
                    name="fdeOwnerId"
                    defaultValue={account?.fdeOwnerId ?? defaultOwner}
                    required
                  >
                    {owners.map((owner) => (
                      <option key={owner.id} value={owner.id}>
                        {owner.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  ARR (USD)
                  <input
                    className={fieldClass}
                    name="arr"
                    type="number"
                    min="0"
                    max="2147483647"
                    step="1"
                    defaultValue={account?.arr ?? ""}
                  />
                </label>
                <label className="text-sm font-medium sm:col-span-2">
                  Partner owner
                  <input
                    className={fieldClass}
                    name="partnerOwner"
                    defaultValue={account?.partnerOwner ?? ""}
                    maxLength={120}
                  />
                </label>
                <label className="text-sm font-medium">
                  Slack channel URL
                  <input
                    className={fieldClass}
                    name="slackChannelUrl"
                    type="url"
                    defaultValue={account?.slackChannelUrl ?? ""}
                    maxLength={2048}
                  />
                </label>
                <label className="text-sm font-medium">
                  Documentation URL
                  <input
                    className={fieldClass}
                    name="docsUrl"
                    type="url"
                    defaultValue={account?.docsUrl ?? ""}
                    maxLength={2048}
                  />
                </label>
                <label className="text-sm font-medium sm:col-span-2">
                  Environment notes{" "}
                  <span className="font-normal text-muted-foreground">
                    (Markdown)
                  </span>
                  <textarea
                    className={fieldClass}
                    name="environmentNotes"
                    defaultValue={account?.environmentNotes ?? ""}
                    maxLength={8000}
                    rows={4}
                  />
                </label>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => dialog.current?.close()}
                className={`${button} border border-border hover:bg-secondary`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`${button} bg-primary text-primary-foreground hover:brightness-95 disabled:opacity-60`}
              >
                {busy
                  ? "Saving…"
                  : mode === "archive"
                    ? "Archive account"
                    : account
                      ? "Save changes"
                      : "Create account"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
