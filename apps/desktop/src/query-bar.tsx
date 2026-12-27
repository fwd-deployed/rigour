import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Answer, type Bridge, errorText } from "./bridge";

// Cmd+Shift+Space on macOS, Ctrl+Shift+Space elsewhere. The app also registers
// it globally, which dispatches "rigour-query".
export const isQueryShortcut = (
  event: Pick<KeyboardEvent, "code" | "shiftKey" | "metaKey" | "ctrlKey">,
  mac: boolean,
) =>
  event.code === "Space" &&
  event.shiftKey &&
  (mac ? event.metaKey : event.ctrlKey);

export function AnswerView({ answer }: { answer: Answer }) {
  return (
    <div className="answer">
      <p>{answer.answer}</p>
      <ul>
        {answer.citations.map((citation) => (
          <li key={citation.number} title={citation.excerpt}>
            [{citation.number}] {citation.excerpt}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function QueryBar({ api }: { api: Bridge }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // A slow answer must not replace a newer one.
  const latest = useRef(0);

  useEffect(() => {
    const show = () => {
      setOpen(true);
      input.current?.focus();
      input.current?.select();
    };
    const mac = navigator.userAgent.includes("Mac");
    const press = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      else if (isQueryShortcut(event, mac)) show();
    };
    window.addEventListener("rigour-query", show);
    window.addEventListener("keydown", press);
    return () => {
      window.removeEventListener("rigour-query", show);
      window.removeEventListener("keydown", press);
    };
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function ask(event: FormEvent) {
    event.preventDefault();
    const question = input.current?.value.trim();
    if (!question) return;
    const request = ++latest.current;
    setBusy(true);
    setAnswer(null);
    setError("");
    api
      .quickQuery(question)
      .then((found) => request === latest.current && setAnswer(found))
      .catch(
        (cause) => request === latest.current && setError(errorText(cause)),
      )
      .finally(() => request === latest.current && setBusy(false));
  }

  const mac =
    typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Ask ({mac ? "⌘⇧Space" : "Ctrl+Shift+Space"})
      </button>
    );
  return (
    <section aria-label="Quick question">
      <form onSubmit={ask}>
        <input
          ref={input}
          aria-label="Question"
          placeholder="Ask about this account (Esc closes)"
          maxLength={500}
        />
      </form>
      {busy && <p role="status">Looking…</p>}
      {error && <p role="alert">{error}</p>}
      {answer && <AnswerView answer={answer} />}
    </section>
  );
}
