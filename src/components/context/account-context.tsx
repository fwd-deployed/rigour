"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SearchPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import type { Citation } from "@/lib/ai/rag";
import { contextButton, IndexButton } from "./index-button";

const input =
  "min-w-0 flex-1 basis-60 rounded-md border border-border bg-card px-3 py-1.5 text-sm";
const labels: Record<string, string> = {
  github: "GitHub",
  markdown: "Markdown",
  deployment: "Deployment topology",
  slack: "Slack",
  meeting: "Meeting",
};

type Result = {
  id: string;
  source: string;
  sourceUrl: string | null;
  content: string;
};

export function AccountContext({
  canEdit,
  accountId,
  sources,
  indexed,
}: {
  canEdit: boolean;
  accountId: string;
  sources: { id: string; url: string }[];
  indexed: { source: string; chunks: number }[];
}) {
  const router = useRouter();
  const api = `/api/accounts/${accountId}/context`;
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<{
    answer: string;
    citations: Citation[];
  } | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);

  async function request(url: string, method = "GET", body?: object) {
    setError("");
    try {
      const response = await fetch(url, {
        method,
        ...(body && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      });
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(result.error);
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed.");
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const url = new FormData(form).get("url");
    if (await request(api, "POST", { url })) {
      form.reset();
      router.refresh();
    }
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = new FormData(event.currentTarget).get("question");
    setAnswer(null);
    setAsking(true);
    setAnswer(
      (await request("/api/ai/answer", "POST", { accountId, question })) ??
        null,
    );
    setAsking(false);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q"));
    const result = await request(`${api}?${new URLSearchParams({ q })}`);
    setResults(result?.results ?? null);
  }

  return (
    <div className="mt-6 space-y-4">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Card className="p-5">
        <h2 className="font-semibold">Context sources</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Indexing covers repositories linked on this account&apos;s use cases,
          its deployments, and the URLs below.
        </p>
        <ul className="mt-3 space-y-2 text-sm">
          {sources.map((source) => (
            <li key={source.id} className="flex items-center gap-3">
              <span className="min-w-0 wrap-anywhere">{source.url}</span>
              {canEdit && (
                <button
                  type="button"
                  className="text-link hover:underline"
                  aria-label={`Remove ${source.url}`}
                  onClick={async () => {
                    if (await request(api, "DELETE", { sourceId: source.id }))
                      router.refresh();
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
            <input
              name="url"
              type="url"
              required
              aria-label="Source URL"
              placeholder="Markdown or GitHub repository URL"
              className={input}
            />
            <button type="submit" className={contextButton}>
              Add source
            </button>
          </form>
        )}
        {canEdit && <IndexButton accountId={accountId} label="Index now" />}
        <p className="mt-2 text-xs text-muted-foreground">
          {indexed.length
            ? `Indexed chunks: ${indexed
                .map(({ source, chunks }) => `${labels[source]} ${chunks}`)
                .join(", ")}.`
            : "Nothing indexed yet."}
        </p>
      </Card>
      <Card className="p-5">
        <h2 className="font-semibold">Ask about this account</h2>
        <form onSubmit={ask} className="mt-3 flex flex-wrap gap-2">
          <input
            name="question"
            required
            maxLength={500}
            aria-label="Question"
            placeholder="How does this customer connect to us?"
            className={input}
          />
          <button type="submit" disabled={asking} className={contextButton}>
            {asking ? "Answering…" : "Ask"}
          </button>
        </form>
        {answer && (
          <div aria-label="Answer" role="region" className="mt-4 text-sm">
            <p className="whitespace-pre-wrap wrap-anywhere">{answer.answer}</p>
            <ol aria-label="Citations" className="mt-3 space-y-3">
              {answer.citations.map((citation, index) => (
                <li key={index}>
                  <p className="text-xs text-muted-foreground wrap-anywhere">
                    [{index + 1}]{" "}
                    {labels[citation.source_type] ?? citation.source_type} ·{" "}
                    <a
                      className="text-link hover:underline"
                      href={citation.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {citation.url}
                    </a>
                  </p>
                  <p className="mt-1 wrap-anywhere">{citation.excerpt}</p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Card>
      <Card className="p-5">
        <h2 className="font-semibold">Search context</h2>
        <form onSubmit={search} className="mt-3 flex flex-wrap gap-2">
          <input
            name="q"
            type="search"
            required
            maxLength={500}
            aria-label="Search context"
            placeholder="PrivateLink"
            className={input}
          />
          <button type="submit" className={contextButton}>
            Search
          </button>
        </form>
        {results && (
          <ul aria-label="Search results" className="mt-4 space-y-4 text-sm">
            {results.map((result) => (
              <li key={result.id}>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {labels[result.source] ?? result.source}
                  {result.sourceUrl && (
                    <>
                      {" · "}
                      <a
                        className="text-link hover:underline"
                        href={result.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.sourceUrl}
                      </a>
                    </>
                  )}
                </p>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere">
                  {result.content}
                </p>
              </li>
            ))}
            {!results.length && (
              <li>
                <EmptyState
                  compact
                  icon={SearchPixelIcon}
                  title="No matching context."
                  description="We dug through every chunk. Try different words."
                />
              </li>
            )}
          </ul>
        )}
      </Card>
    </div>
  );
}
