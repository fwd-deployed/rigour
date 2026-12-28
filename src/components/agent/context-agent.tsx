"use client";

import { ArrowUp, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AgentReply, AgentScope } from "@/lib/agent/types";
import { tooltip } from "@/lib/tooltip";
import { isOutsideClick, trackOutsidePress } from "@/lib/outside-click";
import { PatternsPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { ShortcutHint } from "@/components/ui/shortcut-hint";
import { DraftCard } from "./draft-card";

type Turn =
  | { role: "user"; content: string }
  | ({ role: "assistant"; content: string } & AgentReply);

const scopePaths: Record<string, AgentScope["type"]> = {
  accounts: "account",
  "use-cases": "useCase",
  deployments: "deployment",
};

export function agentScope(pathname: string): AgentScope | undefined {
  const [, section, id] = pathname.split("/");
  const type = scopePaths[section];
  return type && id ? { type, id } : undefined;
}

const subscribeToPlatform = () => () => {};
const serverShortcutHint = () => "Ctrl+J";
const shortcutHintForPlatform = () =>
  /^(Mac|iPhone|iPad|iPod)/i.test(navigator.platform) ? "⌘J" : "Ctrl+J";

export function ContextAgent({ canEdit }: { canEdit: boolean }) {
  const pathname = usePathname();
  const scope = agentScope(pathname);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const shortcutHint = useSyncExternalStore(
    subscribeToPlatform,
    shortcutHintForPlatform,
    serverShortcutHint,
  );

  function show() {
    const modal = dialog.current;
    if (!modal || document.querySelector("dialog[open]")) return;
    modal.showModal();
    setOpen(true);
    modal.querySelector("textarea")?.focus({ preventScroll: true });
  }

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (
        event.key.toLowerCase() !== "j" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat
      )
        return;
      event.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else show();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Ask agent ${shortcutHint}`}
        onClick={show}
        className="flex min-h-11 shrink-0 items-center gap-2 rounded-md max-md:absolute max-md:top-4 max-md:right-4 md:min-h-9 border border-border bg-card px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <Sparkles aria-hidden className="size-4 shrink-0" />
        <span>Ask agent</span>
        <kbd className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] whitespace-nowrap max-md:hidden">
          <ShortcutHint hint={shortcutHint} />
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="Context agent"
        onClose={() => setOpen(false)}
        onPointerDown={trackOutsidePress}
        onClick={(event) => {
          if (isOutsideClick(event)) event.currentTarget.close();
        }}
        className="drawer fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[min(28rem,calc(100%-3rem))] border-l border-border bg-card text-card-foreground shadow-2xl"
      >
        {/* Keyed by scope, so a conversation never carries across records. */}
        <Conversation
          canEdit={canEdit}
          key={scope ? `${scope.type}:${scope.id}` : "workspace"}
          scope={scope}
          open={open}
          close={() => dialog.current?.close()}
        />
      </dialog>
    </>
  );
}

function Conversation({
  canEdit,
  scope,
  open,
  close,
}: {
  canEdit: boolean;
  scope: AgentScope | undefined;
  open: boolean;
  close: () => void;
}) {
  const [label, setLabel] = useState(scope ? "" : "Whole workspace");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const type = scope?.type;
  const id = scope?.id;

  useEffect(() => {
    if (!open || !type || !id) return;
    const controller = new AbortController();
    fetch(`/api/agent?${new URLSearchParams({ type, id })}`, {
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((result: { label?: string; error?: string }) =>
        setLabel(result.label ?? result.error ?? ""),
      )
      .catch(() => {});
    return () => controller.abort();
  }, [open, type, id]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, busy]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const content = value.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content }];
    setTurns(next);
    setValue("");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          messages: next.map(({ role, content }) => ({ role, content })),
        }),
      });
      const result = (await response.json()) as AgentReply & { error?: string };
      if (!response.ok) throw new Error(result.error);
      setTurns([
        ...next,
        { role: "assistant", content: result.answer, ...result },
      ]);
    } catch (cause) {
      // Let the message be sent again.
      setTurns(turns);
      setValue(content);
      setError((cause instanceof Error && cause.message) || "No answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-12 items-center gap-3 border-b border-border px-4 py-2 md:min-h-16">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm font-semibold">Context agent</h2>
          <p className="truncate text-xs text-muted-foreground">
            Scope: {label || "Loading…"}
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          {...tooltip("Close", "Close agent")}
          className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div role="log" className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!turns.length && (
          <EmptyState
            icon={PatternsPixelIcon}
            title="Ready when you are"
            description="Ask about blockers, deployments, or past discussions, or ask for an Ask, Follow-up, or activity to be drafted."
          />
        )}
        {turns.map((turn, index) =>
          turn.role === "user" ? (
            <p
              key={index}
              className="ml-8 rounded-lg bg-secondary px-3 py-2 text-sm break-words whitespace-pre-wrap"
            >
              {turn.content}
            </p>
          ) : (
            <div key={index} className="space-y-3">
              <p className="text-sm break-words whitespace-pre-wrap">
                {turn.content}
              </p>
              {turn.citations.length > 0 && (
                <ul aria-label="Citations" className="space-y-2 text-xs">
                  {turn.citations.map((citation) => (
                    <li key={citation.number}>
                      [{citation.number}]{" "}
                      <Link
                        href={citation.url}
                        onClick={close}
                        {...(!citation.url.startsWith("/") && {
                          target: "_blank",
                          rel: "noreferrer",
                        })}
                        className="font-medium break-all text-link underline underline-offset-4"
                      >
                        {citation.source_type.replaceAll("_", " ")}
                      </Link>
                      <span className="line-clamp-2 text-muted-foreground">
                        {citation.excerpt}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {canEdit &&
                turn.drafts.map((draft, position) => (
                  <DraftCard key={position} draft={draft} onNavigate={close} />
                ))}
            </div>
          ),
        )}
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            Thinking…
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="border-t border-border p-3">
        <div className="flex items-end rounded-md border border-border bg-background has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-ring">
          <textarea
            aria-label="Message the agent"
            rows={2}
            maxLength={2000}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                send();
              }
            }}
            placeholder="Ask or request a draft…"
            className="min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-sm focus-visible:outline-none"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={busy || !value.trim()}
            className="m-1.5 grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground focus-visible:outline-offset-2 enabled:hover:bg-primary/90 disabled:opacity-60"
          >
            <ArrowUp aria-hidden className="size-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
