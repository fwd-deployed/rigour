"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  connectorFields,
  deploymentFacets,
  deploymentFacetKeys,
  readDeploymentFormFields,
  type DeploymentConnector,
} from "@/lib/deployment-topology";
import type { DeploymentDetails } from "@/lib/deployment-store";

const input =
  "mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
const button =
  "rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-60";
const blankConnector = { name: "", kind: "", endpointOrTarget: "", status: "" };

export function DeploymentActions({
  deployment: currentDeployment,
  accounts,
}: {
  deployment?: DeploymentDetails;
  accounts: { id: string; name: string }[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nextKey = useRef(0);
  const router = useRouter();
  const [mode, setMode] = useState<"edit" | "delete">();
  const [initial, setInitial] = useState<DeploymentDetails>();
  const deployment = mode ? initial : currentDeployment;
  const [connectors, setConnectors] = useState<
    (DeploymentConnector & { key: number })[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title =
    mode === "delete"
      ? "Delete deployment?"
      : deployment
        ? "Edit deployment"
        : "New deployment";

  function open(next: "edit" | "delete") {
    setInitial(currentDeployment);
    setMode(next);
    setError("");
    setConnectors(
      (currentDeployment?.connectors ?? []).map((item, key) => ({
        ...item,
        key,
      })),
    );
    nextKey.current = currentDeployment?.connectors.length ?? 0;
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !mode) return;
    const fields =
      mode === "edit"
        ? readDeploymentFormFields(
            new FormData(event.currentTarget),
            connectors,
            initial,
          )
        : null;
    if (initial && fields && !Object.keys(fields).length) {
      dialog.current?.close();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        deployment ? `/api/deployments/${deployment.id}` : "/api/deployments",
        {
          method: mode === "delete" ? "DELETE" : deployment ? "PATCH" : "POST",
          ...(fields && {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fields),
          }),
        },
      );
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        setError(result.error ?? "Could not save the deployment.");
        return;
      }
      dialog.current?.close();
      if (mode === "delete") router.replace("/deployments");
      router.refresh();
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className={button}
        onClick={() => open("edit")}
        disabled={!currentDeployment && !accounts.length}
      >
        {deployment ? "Edit deployment" : "New deployment"}
      </button>
      {!currentDeployment && !accounts.length && (
        <p className="self-center text-sm text-muted-foreground">
          Create an account before adding a deployment.
        </p>
      )}
      {deployment && (
        <button type="button" className={button} onClick={() => open("delete")}>
          Delete deployment
        </button>
      )}
      <dialog
        ref={dialog}
        aria-label={title}
        onClose={() => setMode(undefined)}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-border bg-card text-foreground shadow-xl backdrop:bg-black/35"
      >
        {mode && (
          <form className="space-y-4 p-5" onSubmit={submit}>
            <h2 className="text-xl font-semibold">{title}</h2>
            {mode === "delete" ? (
              <p className="text-sm">
                This will permanently remove {deployment?.name}. Linked use
                cases will stay on the account.
              </p>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm">
                    Name
                    <input
                      name="name"
                      className={input}
                      defaultValue={deployment?.name}
                      maxLength={120}
                      required
                    />
                  </label>
                  {!deployment && (
                    <label className="text-sm">
                      Account
                      <select
                        name="accountId"
                        className={input}
                        required
                        defaultValue={
                          accounts.length === 1 ? accounts[0].id : ""
                        }
                      >
                        <option value="" disabled>
                          Select an account
                        </option>
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {deploymentFacetKeys.map((key) => (
                    <label key={key} className="text-sm">
                      {deploymentFacets[key].label}
                      <select
                        name={key}
                        className={input}
                        required
                        defaultValue={deployment?.[key] ?? ""}
                      >
                        <option value="" disabled>
                          Select an option
                        </option>
                        {deploymentFacets[key].values.map((option) => (
                          <option key={option}>{option}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label className="text-sm">
                    Region
                    <input
                      name="region"
                      className={input}
                      defaultValue={deployment?.region ?? ""}
                      maxLength={120}
                    />
                  </label>
                </div>
                <label className="block text-sm">
                  Networking stack (Markdown)
                  <textarea
                    className={input}
                    name="networkingStack"
                    rows={4}
                    maxLength={8000}
                    defaultValue={deployment?.networkingStack ?? ""}
                  />
                </label>
                <label className="block text-sm">
                  Security and compliance notes (Markdown)
                  <textarea
                    className={input}
                    name="securityAndComplianceNotes"
                    rows={4}
                    maxLength={8000}
                    defaultValue={deployment?.securityAndComplianceNotes ?? ""}
                  />
                </label>
                <fieldset className="space-y-2">
                  <legend className="mb-2 font-semibold">
                    Connectors and private links
                  </legend>
                  {connectors.map((connector, index) => (
                    <fieldset
                      key={connector.key}
                      className="grid gap-2 rounded-md border border-border px-3 pb-3 sm:grid-cols-2"
                    >
                      <legend className="text-sm">Connector {index + 1}</legend>
                      {connectorFields.map(([field, label]) => (
                        <label key={field} className="text-sm">
                          {label}
                          <input
                            className={input}
                            value={connector[field]}
                            maxLength={300}
                            required
                            onChange={(event) => {
                              const value = event.target.value;
                              setConnectors((items) =>
                                items.map((item) =>
                                  item.key === connector.key
                                    ? { ...item, [field]: value }
                                    : item,
                                ),
                              );
                            }}
                          />
                        </label>
                      ))}
                      <button
                        type="button"
                        className={button}
                        onClick={() =>
                          setConnectors((items) =>
                            items.filter((item) => item.key !== connector.key),
                          )
                        }
                      >
                        Remove connector {index + 1}
                      </button>
                    </fieldset>
                  ))}
                  <button
                    type="button"
                    className={button}
                    disabled={connectors.length >= 30}
                    onClick={() => {
                      const key = nextKey.current++;
                      setConnectors((items) => [
                        ...items,
                        { ...blankConnector, key },
                      ]);
                    }}
                  >
                    Add connector
                  </button>
                </fieldset>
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
                className={button}
                onClick={() => dialog.current?.close()}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                disabled={busy}
              >
                {busy
                  ? "Saving…"
                  : mode === "delete"
                    ? "Delete deployment"
                    : deployment
                      ? "Save deployment"
                      : "Create deployment"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
