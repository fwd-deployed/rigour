"use client";

import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ContactsIcon, AccountsPixelIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import {
  contactFormFields,
  contactPersonas,
  contactPersonaVariants,
  type ContactFields,
} from "@/lib/contacts";
import { tooltip } from "@/lib/tooltip";

type ContactRow = ContactFields & { id: string };
type DialogMode =
  { kind: "add" } | { kind: "edit" | "delete"; contact: ContactRow };

const button =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium disabled:opacity-60";
const input =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
const textFields = [
  { key: "name", label: "Name", type: "text", maxLength: 120, required: true },
  { key: "roleTitle", label: "Role title", type: "text", maxLength: 120 },
  { key: "email", label: "Email", type: "email", maxLength: 254 },
  {
    key: "commsChannel",
    label: "Comms channel",
    type: "text",
    maxLength: 300,
    placeholder: "Slack: @name",
  },
] as const;

export function ContactsPanel({
  canEdit,
  accountId,
  contacts,
}: {
  canEdit: boolean;
  accountId: string;
  contacts: ContactRow[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<DialogMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const contact = mode && "contact" in mode ? mode.contact : undefined;
  const title =
    mode?.kind === "delete"
      ? "Delete Contact?"
      : mode?.kind === "edit"
        ? "Edit Contact"
        : "Add Contact";

  function open(next: DialogMode) {
    setMode(next);
    setError("");
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode || busy) return;
    const fields =
      mode.kind === "delete"
        ? null
        : contactFormFields(new FormData(event.currentTarget), contact);
    if (mode.kind === "edit" && fields && !Object.keys(fields).length) {
      dialog.current?.close();
      return;
    }
    setBusy(true);
    setError("");
    const base = `/api/accounts/${accountId}/contacts`;
    try {
      const response = await fetch(
        contact ? `${base}/${contact.id}` : base,
        fields
          ? {
              method: contact ? "PATCH" : "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(fields),
            }
          : { method: "DELETE" },
      );
      if (response.ok) {
        dialog.current?.close();
        router.refresh();
        return;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not save the contact.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6" aria-labelledby="contacts-heading">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2
            id="contacts-heading"
            className="flex items-center gap-2 font-semibold"
          >
            <ContactsIcon aria-hidden className="size-4 text-link" /> Contacts
          </h2>
          {canEdit && (
            <button
              type="button"
              onClick={() => open({ kind: "add" })}
              className={`${button} bg-primary text-primary-foreground hover:brightness-95`}
            >
              <Plus aria-hidden className="size-4" /> Add contact
            </button>
          )}
        </div>
        {contacts.length ? (
          <ul className="rows divide-y divide-border border-t border-border">
            {contacts.map((row) => (
              <li
                key={row.id}
                id={`contact-${row.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:flex-nowrap"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="text-sm font-semibold break-words">
                      {row.name}
                    </h3>
                    <Badge variant={contactPersonaVariants[row.persona]}>
                      {row.persona}
                    </Badge>
                  </div>
                  {row.roleTitle && (
                    <p className="mt-1 text-xs break-words text-muted-foreground">
                      {row.roleTitle}
                    </p>
                  )}
                </div>
                <div className="min-w-0 flex-[0.8] text-xs break-words text-muted-foreground">
                  {row.email && <p>{row.email}</p>}
                  {row.commsChannel && (
                    <p className={row.email ? "mt-1" : undefined}>
                      {row.commsChannel}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {canEdit && (
                    <button
                      type="button"
                      {...tooltip("Edit", `Edit ${row.name}`)}
                      onClick={() => open({ kind: "edit", contact: row })}
                      className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                    >
                      <Pencil aria-hidden className="size-4" />
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      {...tooltip("Delete", `Delete ${row.name}`)}
                      onClick={() => open({ kind: "delete", contact: row })}
                      className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            compact
            icon={AccountsPixelIcon}
            title="No contacts yet."
            description="Add a champion, stakeholder, or teammate for this account."
            className="border-t border-border"
          />
        )}
      </Card>
      <dialog
        ref={dialog}
        aria-label={title}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setMode(null)}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-card text-foreground shadow-xl backdrop:bg-black/35"
      >
        {canEdit && mode && (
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
            {mode.kind === "delete" ? (
              <p className="text-sm text-muted-foreground">
                <strong>{mode.contact.name}</strong> will be permanently removed
                from this account.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {textFields.map(({ key, label, ...props }) => (
                  <label key={key} className="text-sm font-medium">
                    {label}
                    <input
                      className={input}
                      name={key}
                      defaultValue={contact?.[key] ?? ""}
                      {...props}
                    />
                  </label>
                ))}
                <label className="text-sm font-medium">
                  Persona
                  <select
                    className={input}
                    name="persona"
                    defaultValue={contact?.persona ?? ""}
                    required
                  >
                    <option value="" disabled>
                      Select persona
                    </option>
                    {contactPersonas.map((persona) => (
                      <option key={persona}>{persona}</option>
                    ))}
                  </select>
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
                className={`${button} bg-primary text-primary-foreground hover:brightness-95`}
              >
                {busy
                  ? "Saving…"
                  : mode.kind === "delete"
                    ? "Delete contact"
                    : mode.kind === "edit"
                      ? "Save changes"
                      : "Add contact"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
