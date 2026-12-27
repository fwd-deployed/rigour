"use client";

import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  readUseCaseFormFields,
  useCaseStages,
  type UseCaseFields,
} from "@/lib/use-cases";
import { tooltip } from "@/lib/tooltip";
import { disambiguateOptions } from "@/lib/quick-add-options";

type Option = { id: string; name: string };
type EditableUseCase = UseCaseFields & { id: string };
const button =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium disabled:opacity-60";
const input =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
const notes = [
  {
    key: "successCriteria",
    label: "Written success criteria / evals (Markdown)",
  },
  { key: "promisedIntegrations", label: "Promised integrations" },
  { key: "complianceNotes", label: "Compliance notes (Markdown)" },
] as const;
const urls = [
  { key: "repoUrl", label: "Repository URL" },
  { key: "trackerUrl", label: "Tracker URL (Linear / Jira)" },
] as const;

export function UseCaseActions({
  useCase,
  accounts,
  owners,
  defaultOwner,
  deployments,
}: {
  useCase?: EditableUseCase;
  accounts: Option[];
  owners: Option[];
  defaultOwner?: string;
  deployments: (Option & { accountId: string })[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [initial, setInitial] = useState<EditableUseCase>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accountId, setAccountId] = useState("");
  const [deploymentId, setDeploymentId] = useState("");
  const title =
    mode === "delete"
      ? "Delete Use Case?"
      : initial
        ? "Edit Use Case"
        : "Use Case Kickoff";

  function open(next: "edit" | "delete") {
    setInitial(useCase);
    setAccountId(useCase?.accountId ?? "");
    setDeploymentId(useCase?.deploymentId ?? "");
    setMode(next);
    setError("");
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !mode) return;
    const fields =
      mode === "delete"
        ? null
        : readUseCaseFormFields(new FormData(event.currentTarget), initial);
    if (initial && fields && !Object.keys(fields).length) {
      dialog.current?.close();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        initial ? `/api/use-cases/${initial.id}` : "/api/use-cases",
        fields
          ? {
              method: initial ? "PATCH" : "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(fields),
            }
          : { method: "DELETE" },
      );
      if (response.ok) {
        dialog.current?.close();
        if (mode === "delete") router.replace("/use-cases");
        router.refresh();
        return;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not save the use case.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {useCase ? (
        <>
          <button
            type="button"
            className={`${button} border border-border bg-card hover:bg-secondary`}
            onClick={() => open("edit")}
            {...tooltip("Edit")}
          >
            <Pencil aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            className={`${button} border border-border bg-card hover:bg-secondary`}
            onClick={() => open("delete")}
            {...tooltip("Delete")}
          >
            <Trash2 aria-hidden className="size-4" />
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={!accounts.length}
          className={`${button} min-h-10 bg-primary text-primary-foreground hover:brightness-95`}
          onClick={() => open("edit")}
        >
          <Plus aria-hidden className="size-4" /> New use case
        </button>
      )}
      <dialog
        ref={dialog}
        aria-label={title}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setMode(null)}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-border bg-card text-foreground shadow-xl backdrop:bg-black/35"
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
            {mode === "delete" ? (
              <p className="text-sm text-muted-foreground">
                <strong>{initial?.title}</strong> will be permanently removed.
                Related asks and activities will stay on the account.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium">
                  Account
                  <select
                    className={input}
                    name="accountId"
                    value={accountId}
                    onChange={(event) => {
                      setAccountId(event.target.value);
                      setDeploymentId("");
                    }}
                    required
                  >
                    <option value="" disabled>
                      Select an account
                    </option>
                    {accounts.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Deployment (optional)
                  <select
                    className={input}
                    name="deploymentId"
                    value={deploymentId}
                    onChange={(event) => setDeploymentId(event.target.value)}
                  >
                    <option value="">No deployment</option>
                    {disambiguateOptions(
                      deployments
                        .filter((option) => option.accountId === accountId)
                        .map(({ id, name }) => ({ id, label: name })),
                    ).map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Title (use case)
                  <input
                    className={input}
                    name="title"
                    defaultValue={initial?.title}
                    maxLength={120}
                    required
                  />
                </label>
                <label className="text-sm font-medium">
                  Stage
                  <select
                    className={input}
                    name="stage"
                    defaultValue={initial?.stage ?? "Scoping"}
                  >
                    {useCaseStages.map((stage) => (
                      <option key={stage}>{stage}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Target go-live date
                  <input
                    className={input}
                    name="targetGoLiveDate"
                    type="date"
                    defaultValue={initial?.targetGoLiveDate ?? ""}
                  />
                </label>
                <label className="text-sm font-medium sm:col-span-2">
                  FDE owner
                  <select
                    className={input}
                    name="fdeOwnerId"
                    defaultValue={initial?.fdeOwnerId ?? defaultOwner}
                    required
                  >
                    {owners.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </label>
                {notes.map(({ key, label }) => (
                  <label
                    key={key}
                    className="text-sm font-medium sm:col-span-2"
                  >
                    {label}
                    <textarea
                      className={input}
                      name={key}
                      defaultValue={initial?.[key] ?? ""}
                      rows={2}
                      maxLength={8000}
                    />
                  </label>
                ))}
                {urls.map(({ key, label }) => (
                  <label key={key} className="text-sm font-medium">
                    {label}
                    <input
                      className={input}
                      type="url"
                      name={key}
                      defaultValue={initial?.[key] ?? ""}
                      maxLength={2048}
                    />
                  </label>
                ))}
              </div>
            )}
            {error && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                className={`${button} border border-border hover:bg-secondary`}
                type="button"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button
                className={`${button} bg-primary text-primary-foreground hover:brightness-95`}
                type="submit"
                disabled={busy}
              >
                {busy
                  ? "Saving…"
                  : mode === "delete"
                    ? "Delete use case"
                    : initial
                      ? "Save changes"
                      : "Create use case"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
