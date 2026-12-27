"use client";

import { Check, Clipboard, Download, FileText, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { loadStatusExport } from "@/lib/status-export-action";
import { tooltip } from "@/lib/tooltip";

const button =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-link hover:bg-secondary disabled:opacity-50";

export function StatusExportActions({
  kind,
  id,
}: {
  kind: "account" | "deployment";
  id: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [report, setReport] =
    useState<Awaited<ReturnType<typeof loadStatusExport>>>(null);
  const [loading, setLoading] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">(
    "idle",
  );

  async function preview() {
    setReport(null);
    setCopyStatus("idle");
    setLoading(true);
    dialog.current?.showModal();
    try {
      setReport(await loadStatusExport(kind, id));
    } catch {
      setReport(null);
    } finally {
      setLoading(false);
    }
  }

  async function copy(markdown: string) {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }

  function download(markdown: string, filename: string) {
    const url = URL.createObjectURL(
      new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <>
      <button
        type="button"
        {...tooltip("Export Status")}
        className={button}
        disabled={loading}
        onClick={() => void preview()}
      >
        <FileText aria-hidden className="size-4" />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/35 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-display text-xl font-semibold">
              Markdown status export
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Preview the exact Markdown before sharing it with your team.
            </p>
          </div>
          <form method="dialog">
            <button
              type="submit"
              {...tooltip("Close", "Close preview")}
              className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
            >
              <X aria-hidden className="size-4" />
            </button>
          </form>
        </div>
        {loading ? (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            Preparing status export…
          </p>
        ) : report ? (
          <>
            <pre
              tabIndex={0}
              className="my-4 max-h-[55dvh] overflow-auto rounded-lg border border-border bg-secondary/50 p-4 text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap"
            >
              {report.markdown}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                onClick={() => void copy(report.markdown)}
                {...tooltip(
                  copyStatus === "copied" ? "Copied" : "Copy Markdown",
                )}
              >
                {copyStatus === "copied" ? (
                  <Check aria-hidden className="size-4" />
                ) : (
                  <Clipboard aria-hidden className="size-4" />
                )}
              </button>
              <button
                type="button"
                className={button}
                onClick={() => download(report.markdown, report.filename)}
                {...tooltip("Download .md")}
              >
                <Download aria-hidden className="size-4" />
              </button>
            </div>
            {copyStatus === "copied" && (
              <p role="status" className="sr-only">
                Status Markdown copied.
              </p>
            )}
            {copyStatus === "error" && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                Could not copy automatically. Select and copy the preview text
                above.
              </p>
            )}
          </>
        ) : (
          <p role="alert" className="mt-4 text-sm text-destructive">
            Could not load the status export. Close the preview and try again.
          </p>
        )}
      </dialog>
    </>
  );
}
