"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import {
  decodeTranscript,
  parseTranscript,
  transcriptFileTypes,
  transcriptValidationError,
} from "@/lib/closeouts/transcript-parser";

const input =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-sm";
const primary =
  "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";

export function NewCloseoutForm({
  accounts,
  useCases,
}: {
  accounts: { id: string; name: string }[];
  useCases: { id: string; accountId: string; title: string }[];
}) {
  const router = useRouter();
  const [accountId, setAccountId] = useState("");
  const [transcript, setTranscript] = useState("");
  const [upload, setUpload] = useState<{
    name: string;
    lines: ReturnType<typeof parseTranscript>;
  } | null>(null);
  const [fileError, setFileError] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const previous = useRef<{ body: string; key: string } | null>(null);
  const lines = upload?.lines ?? parseTranscript(transcript);
  const validation = transcriptValidationError(lines);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setUpload(null);
    setFileError("");
    setError("");
    if (!file) return;
    setTranscript("");
    setReading(true);
    try {
      setUpload({
        name: file.name,
        lines: parseTranscript(
          decodeTranscript(await file.arrayBuffer()),
          file.name,
        ),
      });
    } catch (cause) {
      setFileError(
        cause instanceof Error ? cause.message : "Could not read that file.",
      );
    } finally {
      setReading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (reading || submitting || fileError || validation) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title") ?? "").trim();
    if (!title) {
      setError("Enter a call title.");
      return;
    }
    const time = fields.get("endedAt");
    const endedAt = time ? new Date(String(time)).getTime() : undefined;
    if (
      endedAt !== undefined &&
      (!Number.isFinite(endedAt) || endedAt > Date.now())
    ) {
      setError("Enter a valid call end time in the past.");
      return;
    }
    const body = {
      accountId,
      useCaseId: fields.get("useCaseId") || null,
      title,
      endedAt,
      lines,
    };
    const serialized = JSON.stringify(body);
    setSubmitting(true);
    try {
      if (previous.current?.body !== serialized)
        previous.current = { body: serialized, key: crypto.randomUUID() };
      const response = await fetch("/api/live/closeouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, key: previous.current.key }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? "Could not draft the closeout.");
      }
      previous.current = null;
      setTranscript("");
      setUpload(null);
      router.push("/closeouts");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not draft the closeout.",
      );
      setSubmitting(false);
    }
  }

  return (
    <Card className="mt-6 max-w-2xl p-5">
      {accounts.length ? (
        <form onSubmit={submit}>
          <fieldset disabled={submitting} className="space-y-4">
            <label className="block space-y-1 text-sm font-medium">
              Account
              <select
                className={input}
                value={accountId}
                onChange={(event) => setAccountId(event.currentTarget.value)}
                required
              >
                <option value="">Choose an account</option>
                {accounts.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Use case (optional)
              <select
                key={accountId}
                className={input}
                name="useCaseId"
                disabled={!accountId}
              >
                <option value="">No use case</option>
                {useCases
                  .filter((item) => item.accountId === accountId)
                  .map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Call title
              <input className={input} name="title" maxLength={200} required />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Call ended at (optional)
              <input className={input} type="datetime-local" name="endedAt" />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Paste transcript
              <textarea
                className={input}
                rows={7}
                value={transcript}
                disabled={reading || !!upload || !!fileError}
                onChange={(event) => setTranscript(event.currentTarget.value)}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Upload transcript (.txt, .md, .vtt, .srt)
              <input
                className={input}
                type="file"
                accept={transcriptFileTypes}
                onChange={readFile}
                disabled={reading}
              />
            </label>
            {(upload || fileError) && (
              <button
                type="button"
                className="text-sm text-link hover:underline"
                onClick={(event) => {
                  const file =
                    event.currentTarget.form?.querySelector<HTMLInputElement>(
                      'input[type="file"]',
                    );
                  if (file) file.value = "";
                  setUpload(null);
                  setFileError("");
                }}
              >
                Remove file
              </button>
            )}
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {reading
                ? "Reading file…"
                : upload || transcript.trim()
                  ? `${upload ? `${upload.name}: ` : ""}${lines.length} parsed ${lines.length === 1 ? "line" : "lines"}.`
                  : "The raw transcript is not saved. Extracted drafts go to the review queue."}
            </p>
            {(fileError ||
              error ||
              ((upload || transcript.trim()) && validation)) && (
              <p className="text-sm text-destructive" role="alert">
                {fileError || error || validation}
              </p>
            )}
            <button
              className={primary}
              type="submit"
              disabled={reading || !!fileError || !!validation}
            >
              {submitting ? "Drafting…" : "Draft closeout"}
            </button>
          </fieldset>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          Create an active account before drafting a closeout.
        </p>
      )}
    </Card>
  );
}
