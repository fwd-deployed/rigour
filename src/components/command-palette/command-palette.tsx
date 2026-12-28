"use client";

import { Activity, ArrowUpRight, CirclePlus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/utils";
import type { SearchItem, SearchResults } from "@/lib/search";
import {
  newFollowUpEvent,
  QuickAdd,
  quickAddLabels,
  type QuickAddConfirmation,
  type QuickAddKind,
} from "./quick-add";
import { SearchPixelIcon } from "@/components/icons";
import { tooltip } from "@/lib/tooltip";
import { isOutsideClick, trackOutsidePress } from "@/lib/outside-click";
import { EmptyState } from "@/components/ui/empty-state";
import { ShortcutHint } from "@/components/ui/shortcut-hint";

type Command = { key: string; label: string; subtitle?: string | null } & (
  { href: string } | { kind: QuickAddKind }
);

const commands: Command[] = [
  { key: "log", kind: "activity", label: quickAddLabels.activity },
  { key: "ask", kind: "ask", label: quickAddLabels.ask },
  { key: "account", kind: "account", label: quickAddLabels.account },
  { key: "home", href: "/", label: "Command Center" },
  { key: "accounts", href: "/accounts", label: "Accounts" },
  { key: "useCases", href: "/use-cases", label: "Use Cases" },
  { key: "deployments", href: "/deployments", label: "Deployments" },
];
const groups = [
  ["accounts", "Accounts"],
  ["useCases", "Use Cases"],
  ["deployments", "Deployments"],
  ["contacts", "Contacts"],
  ["asks", "Asks"],
] as const;
type SearchState =
  { query: string; results: SearchResults } | { query: string; error: string };

const subscribeToPlatform = () => () => {};
const serverShortcutHint = () => "Ctrl+K";
const shortcutHintForPlatform = () =>
  /^(Mac|iPhone|iPad|iPod)/i.test(navigator.platform) ? "⌘K" : "Ctrl+K";

export function CommandPalette({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const wasFocused = useRef<HTMLElement | null>(null);
  const saving = useRef(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<QuickAddKind | null>(null);
  const [followUp, setFollowUp] = useState(false);
  const [value, setValue] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [search, setSearch] = useState<SearchState | null>(null);
  const [confirmation, setConfirmation] = useState<QuickAddConfirmation | null>(
    null,
  );
  const shortcutHint = useSyncExternalStore(
    subscribeToPlatform,
    shortcutHintForPlatform,
    serverShortcutHint,
  );
  const query = value.trim();
  const current = search?.query === query ? search : null;
  const results = current && "results" in current ? current.results : null;
  const matched = groups.map(([key, label]) => ({
    label,
    items: (results?.[key] ?? []).map((item: SearchItem) => ({
      ...item,
      key: `${key}:${item.id}`,
    })),
  }));
  const actions = canEdit
    ? commands
    : commands.filter((item) => !("kind" in item));
  const items = [...actions, ...matched.flatMap(({ items }) => items)];
  const selected =
    items.find(({ key }) => key === activeKey) ??
    (query ? matched.find(({ items }) => items.length)?.items[0] : actions[0]);

  function show(initialForm: QuickAddKind | null = null) {
    const modal = dialog.current;
    if (!modal || document.querySelector("dialog[open]")) return;
    wasFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSearch(null);
    setValue("");
    setActiveKey(null);
    setForm(initialForm);
    setFollowUp(initialForm === "activity");
    modal.showModal();
    setOpen(true);
    input.current?.focus();
  }

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (
        event.key.toLowerCase() !== "k" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat
      )
        return;
      event.preventDefault();
      if (dialog.current?.open) {
        if (!saving.current) dialog.current.close();
      } else show();
    }
    const newFollowUp = () => {
      if (canEdit) show("activity");
    };
    window.addEventListener("keydown", shortcut);
    window.addEventListener(newFollowUpEvent, newFollowUp);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener(newFollowUpEvent, newFollowUp);
    };
  }, [canEdit]);

  useEffect(() => {
    if (!open || form) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const response = await fetch(
            `/api/search?${new URLSearchParams({ q: query })}`,
            { signal: controller.signal },
          );
          if (!response.ok) throw new Error("Search is unavailable.");
          const results = (await response.json()) as SearchResults;
          if (!controller.signal.aborted) setSearch({ query, results });
        } catch {
          if (!controller.signal.aborted)
            setSearch({
              query,
              error: "Search is unavailable. Try again shortly.",
            });
        }
      },
      query ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [form, open, query]);

  useEffect(() => {
    if (open && !form) input.current?.focus();
  }, [form, open]);

  useEffect(() => {
    if (!confirmation) return;
    const timer = window.setTimeout(() => setConfirmation(null), 6000);
    return () => window.clearTimeout(timer);
  }, [confirmation]);

  function select(item: Command) {
    if ("kind" in item) {
      setForm(item.kind);
      setFollowUp(false);
    } else {
      dialog.current?.close();
      router.push(item.href);
    }
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      select(selected);
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = selected ? items.indexOf(selected) : -1;
    const next =
      index < 0
        ? event.key === "ArrowDown"
          ? 0
          : items.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length;
    const key = items[next].key;
    setActiveKey(key);
    document
      .getElementById(`command-${key}`)
      ?.scrollIntoView({ block: "nearest" });
  }

  function row(item: Command) {
    const active = item.key === selected?.key;
    const Icon =
      "kind" in item
        ? item.kind === "activity"
          ? Activity
          : CirclePlus
        : ArrowUpRight;
    return (
      <li
        key={item.key}
        id={`command-${item.key}`}
        role="option"
        aria-selected={active}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => select(item)}
        className={cn(
          "flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 text-sm hover:bg-secondary",
          active && "bg-secondary text-link",
        )}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-link" />
        <span className="min-w-0 flex-1 truncate font-medium">
          {item.label}
        </span>
        {item.subtitle && (
          <span className="max-w-[45%] truncate text-xs text-muted-foreground">
            {item.subtitle}
          </span>
        )}
      </li>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Search / Quick add ${shortcutHint}`}
        onClick={() => show()}
        className="mt-5 flex min-h-11 w-full items-center gap-3 rounded-md border border-border bg-card px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <SearchPixelIcon aria-hidden className="size-5.5 shrink-0" />
        <span className="flex-1 text-left">Search</span>
        <kbd className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] whitespace-nowrap">
          <ShortcutHint hint={shortcutHint} />
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label={
          canEdit && form ? quickAddLabels[form] : "Search and quick add"
        }
        onCancel={(event) => {
          if (saving.current) event.preventDefault();
        }}
        onPointerDown={trackOutsidePress}
        onClick={(event) => {
          if (isOutsideClick(event) && !saving.current)
            event.currentTarget.close();
        }}
        onClose={() => {
          setOpen(false);
          wasFocused.current?.focus();
        }}
        className="inset-x-0 top-[min(12dvh,6rem)] mx-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-xl border border-border bg-card text-card-foreground shadow-2xl backdrop:bg-black/45"
      >
        {open &&
          (canEdit && form ? (
            <QuickAdd
              key={form}
              kind={form}
              initialActivityKind={followUp ? "Follow-up" : undefined}
              onBack={() => setForm(null)}
              onSaving={(value) => {
                saving.current = value;
              }}
              onSave={(confirmation) => {
                dialog.current?.close();
                setConfirmation(confirmation);
                if (form === "account") router.push(confirmation.href);
                router.refresh();
              }}
            />
          ) : (
            <>
              <div className="flex items-center gap-3 border-b border-border px-4 py-2">
                <Search aria-hidden className="size-5 shrink-0 text-link" />
                <input
                  ref={input}
                  role="combobox"
                  aria-label="Search workspace"
                  aria-autocomplete="list"
                  aria-expanded="true"
                  aria-controls="workspace-commands"
                  aria-activedescendant={
                    selected ? `command-${selected.key}` : undefined
                  }
                  value={value}
                  maxLength={200}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setActiveKey(null);
                  }}
                  onKeyDown={navigate}
                  placeholder="Search accounts, use cases, deployments, contacts, asks…"
                  className="min-w-0 flex-1 py-2.5 text-sm outline-none placeholder:text-muted-foreground"
                />
                <button
                  type="button"
                  onClick={() => dialog.current?.close()}
                  {...tooltip("Close", "Close palette")}
                  className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </div>
              <div className="max-h-[min(62dvh,32rem)] overflow-y-auto px-3 py-2">
                <div
                  id="workspace-commands"
                  role="listbox"
                  aria-label="Commands and search results"
                >
                  <ul className="rows" role="group" aria-label="Quick Actions">
                    <li
                      role="presentation"
                      className="px-2.5 py-1.5 text-xs font-semibold text-muted-foreground"
                    >
                      Quick Actions
                    </li>
                    {actions.map(row)}
                  </ul>
                  {matched
                    .filter(({ items }) => items.length)
                    .map(({ label, items }) => (
                      <ul
                        key={label}
                        role="group"
                        aria-label={label}
                        className="rows mt-2 border-t border-border pt-1"
                      >
                        <li
                          role="presentation"
                          className="px-2.5 py-1.5 text-xs font-semibold text-muted-foreground"
                        >
                          {label}
                        </li>
                        {items.map(row)}
                      </ul>
                    ))}
                </div>
                {!current && (
                  <p
                    role="status"
                    className="px-2.5 py-2 text-sm text-muted-foreground"
                  >
                    Searching…
                  </p>
                )}
                {current && "error" in current && (
                  <p
                    role="alert"
                    className="px-2.5 py-2 text-sm text-destructive"
                  >
                    {current.error}
                  </p>
                )}
                {results && !matched.some(({ items }) => items.length) && (
                  <div role="status">
                    <EmptyState
                      compact
                      icon={SearchPixelIcon}
                      title={
                        query ? "No matching records." : "No recent records."
                      }
                      description={
                        query
                          ? "We looked under every pixel. Try a shorter name."
                          : "Records you can jump to will collect here."
                      }
                    />
                  </div>
                )}
              </div>
              <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-xs text-muted-foreground">
                <span>
                  <kbd>↑ ↓</kbd> Navigate
                </span>
                <span>
                  <kbd>Enter</kbd> Select
                </span>
                <span>
                  <kbd>Esc</kbd> Close
                </span>
              </footer>
            </>
          ))}
      </dialog>
      <div
        className={cn(
          "fixed right-4 bottom-4 z-50 max-w-[calc(100%-2rem)]",
          confirmation &&
            "flex items-center gap-4 rounded-lg border border-border bg-card px-4 py-3 text-sm text-card-foreground shadow-lg",
        )}
      >
        <p role="status" className="font-medium">
          {confirmation?.message}
        </p>
        {confirmation && (
          <>
            <Link
              href={confirmation.href}
              onClick={() => setConfirmation(null)}
              className="font-medium text-link underline underline-offset-4"
            >
              {confirmation.linkLabel}
            </Link>
            <button
              type="button"
              onClick={() => setConfirmation(null)}
              {...tooltip("Dismiss", "Dismiss confirmation")}
              className="rounded-md p-1 text-muted-foreground hover:bg-secondary"
            >
              <X aria-hidden className="size-4" />
            </button>
          </>
        )}
      </div>
    </>
  );
}
