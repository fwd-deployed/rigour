"use client";

import { Check, Clipboard, Download, FileText } from "lucide-react";
import { useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { tooltip } from "@/lib/tooltip";

const button =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-semibold text-link hover:bg-secondary";

export function DigestActions({
  markdown,
  generatedDate,
}: {
  markdown: string;
  generatedDate: string;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const filename = `rigour-product-feedback-${generatedDate}.md`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setStatus("copied");
    } catch {
      setStatus("error");
      if (details.current) details.current.open = true;
    }
  }

  function download() {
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
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Markdown digest</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Share the current filtered results with the product team
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            {...tooltip(
              status === "copied" ? "Copied" : "Copy Markdown Digest",
            )}
            className={button}
            onClick={() => void copy()}
          >
            {status === "copied" ? (
              <Check aria-hidden className="size-4" />
            ) : (
              <Clipboard aria-hidden className="size-4" />
            )}
          </button>
          <button
            type="button"
            {...tooltip("Download .md")}
            className={button}
            onClick={download}
          >
            <Download aria-hidden className="size-4" />
          </button>
        </div>
      </div>
      {status === "copied" && (
        <p role="status" className="sr-only">
          Markdown digest copied.
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          Could not copy automatically. Select and copy the preview text below.
        </p>
      )}
      <details ref={details} className="border-t border-border pt-3">
        <summary className="w-fit cursor-pointer text-sm font-semibold text-link hover:underline">
          <FileText
            aria-hidden
            className="mr-1.5 inline size-4 align-text-bottom"
          />{" "}
          Preview Markdown
        </summary>
        <pre
          tabIndex={0}
          className="mt-3 max-h-72 overflow-auto rounded-lg border border-border bg-secondary/50 p-3 text-xs wrap-anywhere whitespace-pre-wrap"
        >
          {markdown}
        </pre>
      </details>
    </Card>
  );
}
