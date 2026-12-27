import { useCallback, useState } from "react";
import { type Bridge, errorText } from "./bridge";

export type CloseoutState =
  | { status: "idle" }
  | { status: "writing" }
  | { status: "ready"; items: number }
  | { status: "failed"; error: string };

// Writes up finished calls. Anything that fails stays queued in the app.
export function useCloseout(api: Bridge) {
  const [state, setState] = useState<CloseoutState>({ status: "idle" });

  const run = useCallback(async () => {
    setState((current) =>
      current.status === "ready" ? current : { status: "writing" },
    );
    try {
      let items = 0;
      for (;;) {
        const saved = await api.closeOut();
        if (!saved) break;
        items += saved.items;
        if (!saved.left) break;
      }
      setState((current) =>
        items
          ? { status: "ready", items }
          : current.status === "ready"
            ? current
            : { status: "idle" },
      );
    } catch (cause) {
      setState({ status: "failed", error: errorText(cause) });
    }
  }, [api]);
  const reset = useCallback(() => setState({ status: "idle" }), []);

  return { state, run, reset };
}

export function CloseoutPanel({
  state,
  server,
  onRetry,
}: {
  state: CloseoutState;
  server: string;
  onRetry: () => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "writing")
    return <p role="status">Writing up the call…</p>;
  if (state.status === "ready")
    return (
      <p role="status">
        Call closeout ready: {state.items} drafts. Review them at {server}
        /closeouts
      </p>
    );
  return (
    <p role="alert">
      {state.error}{" "}
      <button type="button" onClick={onRetry}>
        Retry closeout
      </button>
    </p>
  );
}
