import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type Bridge,
  type CallState,
  type Card,
  type CaptureStatus,
  errorText,
  type Provider,
  type Session,
  type SttDefaults,
  type SttSettings,
  type Transcript,
} from "./bridge";
import { CloseoutPanel, useCloseout } from "./closeout";
import { QueryBar } from "./query-bar";

const labels = { microphone: "Microphone", system: "System audio" };

export function LoginForm({
  busy,
  awaitingBrowser,
  onBrowserSignIn,
  onCompleteBrowserSignIn,
  onSubmit,
}: {
  busy: boolean;
  awaitingBrowser?: boolean;
  onBrowserSignIn?: (server: string) => void;
  onCompleteBrowserSignIn?: (callbackUrl: string) => void;
  onSubmit: (server: string, email: string, password: string) => void;
}) {
  const [server, setServer] = useState("http://localhost:3000");
  const [callbackUrl, setCallbackUrl] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    onSubmit(
      String(fields.get("server")),
      String(fields.get("email")),
      String(fields.get("password")),
    );
  }
  return (
    <form onSubmit={submit}>
      <label>
        Workspace URL
        <input
          name="server"
          value={server}
          onChange={(event) => setServer(event.target.value)}
          required
        />
      </label>
      {onBrowserSignIn && (
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => onBrowserSignIn(server)}
          >
            Sign in with browser (Google / SSO)
          </button>
          {awaitingBrowser && (
            <div>
              <p role="status">
                Finish signing in in your browser. Rigour Live will open
                automatically.
              </p>
              {onCompleteBrowserSignIn && (
                <div>
                  <label>
                    Callback URL
                    <input
                      name="callbackUrl"
                      placeholder="rigour://auth/callback?code=..."
                      value={callbackUrl}
                      onChange={(event) => setCallbackUrl(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const trimmed = callbackUrl.trim();
                          if (trimmed && !busy) {
                            onCompleteBrowserSignIn(trimmed);
                          }
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy || !callbackUrl.trim()}
                    onClick={() => onCompleteBrowserSignIn(callbackUrl.trim())}
                  >
                    Complete sign-in
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <label>
        Email
        <input name="email" type="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" required />
      </label>
      <button disabled={busy}>Sign in</button>
    </form>
  );
}

export function CapturePanel({
  status,
  busy,
  onToggle,
}: {
  status: CaptureStatus;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <section aria-label="Audio capture">
      <p role="status">
        {status.running ? "Listening" : "Not listening"}
        {status.mock && " (test audio)"}. Audio is never saved.
      </p>
      {status.sources.map(({ name, level, error }) => (
        <div key={name}>
          <label>
            {labels[name]}
            <meter min={0} max={1} value={level} />
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
      ))}
      <button type="button" onClick={onToggle} disabled={busy}>
        {status.running ? "Stop listening" : "Start listening"}
      </button>
    </section>
  );
}

export function CallPanel({
  state,
  onPick,
}: {
  state: CallState;
  onPick: (id: string) => void;
}) {
  const { calls, current } = state;
  const choices = calls.filter((call) => call.id !== current?.id);
  return (
    <section aria-label="Current call">
      {current ? (
        <p>
          <strong>{current.account.name}</strong>
          {" · "}
          {current.useCase
            ? `${current.useCase.title} (${current.useCase.stage})`
            : "No use case matched"}
          <br />
          {current.title}
        </p>
      ) : (
        <p>No current call of yours on the calendar.</p>
      )}
      {choices.length > 0 && (
        <label>
          Switch call
          <select value="" onChange={(event) => onPick(event.target.value)}>
            <option value="" disabled>
              Choose…
            </option>
            {choices.map((call) => (
              <option key={call.id} value={call.id}>
                {call.account.name}: {call.title}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}

export function SttForm({
  defaults,
  settings,
  disabled,
  onChange,
}: {
  defaults: SttDefaults;
  settings: SttSettings;
  disabled: boolean;
  onChange: (settings: SttSettings) => void;
}) {
  if (defaults.provider === "mock") return <p>Test transcription.</p>;
  const provider = settings.provider ?? defaults.provider;
  return (
    <fieldset disabled={disabled}>
      <label>
        Transcription
        <select
          value={provider}
          onChange={(event) =>
            onChange({
              ...settings,
              provider: event.target.value as Provider,
            })
          }
        >
          <option value="whisper">Local Whisper</option>
          <option value="deepgram">
            Deepgram (audio leaves this computer)
          </option>
        </select>
      </label>
      {provider === "whisper" ? (
        <label>
          Whisper server URL
          <input
            value={settings.whisperUrl ?? defaults.whisperUrl}
            onChange={(event) =>
              onChange({ ...settings, whisperUrl: event.target.value })
            }
          />
        </label>
      ) : (
        <label>
          Deepgram API key
          <input
            type="password"
            value={settings.deepgramKey ?? ""}
            placeholder={
              defaults.hasDeepgramKey ? "Using DEEPGRAM_API_KEY" : ""
            }
            onChange={(event) =>
              onChange({ ...settings, deepgramKey: event.target.value })
            }
          />
        </label>
      )}
    </fieldset>
  );
}

const maxCards = 6;

// Newest first. A card seen again keeps its place and takes the newer text.
export function addCards(shown: Card[], found: Card[]) {
  const updates = new Map(found.map((card) => [card.id, card]));
  const known = new Set(shown.map((card) => card.id));
  return [
    ...found.filter((card) => !known.has(card.id)),
    ...shown.map((card) => updates.get(card.id) ?? card),
  ].slice(0, maxCards);
}

export function CardList({
  cards,
  queued,
  onQueue,
  onDismiss,
}: {
  cards: Card[];
  queued: Record<string, "saving" | "saved">;
  onQueue: (card: Card) => void;
  onDismiss: (id: string) => void;
}) {
  return (
    <section aria-label="Context cards">
      {cards.map((card) => (
        <article key={card.id} className={card.kind}>
          <header>
            <strong>{card.title}</strong>
            <button
              type="button"
              aria-label={`Dismiss ${card.title}`}
              onClick={() => onDismiss(card.id)}
            >
              ×
            </button>
          </header>
          <p>{card.body}</p>
          {card.ask && (
            <button
              type="button"
              disabled={card.id in queued}
              onClick={() => onQueue(card)}
            >
              {queued[card.id] === "saved" ? "Queued as Ask" : "Queue as Ask"}
            </button>
          )}
        </article>
      ))}
    </section>
  );
}

// Looks up cards as words arrive: by rules at once, then with the model. One
// request of each runs at a time, and the latest words are never skipped.
export function useContextCards(
  api: Bridge,
  callId: string | undefined,
  transcript: Transcript,
) {
  const [state, setState] = useState<{ callId?: string; cards: Card[] }>({
    cards: [],
  });
  const [dismissed, setDismissed] = useState(new Set<string>());
  const [queued, setQueued] = useState<Record<string, "saving" | "saved">>({});
  const [error, setError] = useState("");
  const busy = useRef({ rules: false, model: false });
  const pending = useRef({ rules: false, model: false });

  const lookUp = useCallback(
    function run(model: boolean) {
      const stage = model ? "model" : "rules";
      if (busy.current[stage]) {
        pending.current[stage] = true;
        return;
      }
      busy.current[stage] = true;
      api
        .contextCards(model)
        .then((found) => {
          setError("");
          if (found)
            setState((shown) => ({
              callId: found.callId,
              cards: addCards(
                shown.callId === found.callId ? shown.cards : [],
                found.cards,
              ),
            }));
        })
        .catch((cause) => setError(errorText(cause)))
        .finally(() => {
          busy.current[stage] = false;
          if (pending.current[stage]) {
            pending.current[stage] = false;
            run(model);
          }
        });
    },
    [api],
  );

  const reset = useCallback(() => {
    setState({ cards: [] });
    setDismissed(new Set());
    setQueued({});
    setError("");
  }, []);

  const heard = transcript.entries.map((entry) => entry.text).join("\n");
  const settled = transcript.entries
    .filter((entry) => entry.isFinal)
    .map((entry) => entry.id)
    .join();
  useEffect(() => {
    if (callId && heard) lookUp(false);
  }, [callId, heard, lookUp]);
  useEffect(() => {
    if (callId && settled) lookUp(true);
  }, [callId, settled, lookUp]);

  return {
    // A slow answer for an earlier call must not show on this one.
    cards: state.cards.filter(
      (card) => state.callId === callId && !dismissed.has(card.id),
    ),
    queued,
    error,
    dismiss: (id: string) => setDismissed((ids) => new Set(ids).add(id)),
    queue: (card: Card) => {
      if (!card.ask) return;
      setQueued((items) => ({ ...items, [card.id]: "saving" }));
      api
        .queueAsk(card.ask)
        .then(() => setQueued((items) => ({ ...items, [card.id]: "saved" })))
        .catch((cause) => {
          setError(errorText(cause));
          setQueued((items) =>
            Object.fromEntries(
              Object.entries(items).filter(([id]) => id !== card.id),
            ),
          );
        });
    },
    reset,
  };
}

const speakers = { microphone: "You", system: "Them" };

export function TranscriptPanel({ transcript }: { transcript: Transcript }) {
  const end = useRef<HTMLLIElement>(null);
  const last = transcript.entries.at(-1);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [last?.id, last?.text]);
  return (
    <section aria-label="Transcript">
      {transcript.errors.map((error) => (
        <p key={error} role="alert">
          {error}
        </p>
      ))}
      <ol>
        {transcript.entries.map(({ id, source, text, isFinal }) => (
          <li key={id} className={isFinal ? undefined : "interim"}>
            <strong>{speakers[source]}:</strong> {text}
          </li>
        ))}
        <li ref={end} aria-hidden />
      </ol>
    </section>
  );
}

const noCall: CallState = { calls: [], current: null };
const noTranscript: Transcript = { entries: [], errors: [] };
const idle: CaptureStatus = { running: false, mock: false, sources: [] };

export function App({ api }: { api: Bridge }) {
  const [session, setSession] = useState<Session | null>(null);
  const [capture, setCapture] = useState(idle);
  const [busy, setBusy] = useState(false);
  const [awaitingBrowser, setAwaitingBrowser] = useState(false);
  const [error, setError] = useState("");
  const [call, setCall] = useState(noCall);
  const [transcript, setTranscript] = useState(noTranscript);
  const [defaults, setDefaults] = useState<SttDefaults | null>(null);
  const [settings, setSettings] = useState<SttSettings>({});

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (cause) {
      setError(errorText(cause));
    }
    setBusy(false);
  }

  useEffect(() => {
    // A reloaded window picks up where the app process is.
    Promise.all([api.session(), api.captureStatus()])
      .then(([current, status]) => {
        setSession(current);
        setCapture(status);
      })
      .catch((cause) => setError(errorText(cause)));
  }, [api]);

  useEffect(() => {
    const onAuthChanged = () => {
      setAwaitingBrowser(false);
      setError("");
      api
        .session()
        .then(setSession)
        .catch((cause) => setError(errorText(cause)));
    };
    const onAuthError = (event: Event) => {
      setAwaitingBrowser(false);
      const detail = (event as CustomEvent<unknown>).detail;
      setError(errorText(detail));
    };
    window.addEventListener("rigour-auth-changed", onAuthChanged);
    window.addEventListener("rigour-auth-error", onAuthError);
    return () => {
      window.removeEventListener("rigour-auth-changed", onAuthChanged);
      window.removeEventListener("rigour-auth-error", onAuthError);
    };
  }, [api]);

  useEffect(() => {
    if (!capture.running) return;
    const timer = setInterval(() => {
      api
        .captureStatus()
        .then(setCapture)
        .catch((cause) => setError(errorText(cause)));
    }, 200);
    return () => clearInterval(timer);
  }, [api, capture.running]);

  useEffect(() => {
    api
      .sttDefaults()
      .then(setDefaults)
      .catch((cause) => setError(errorText(cause)));
  }, [api]);

  const signedIn = session !== null;
  const context = useContextCards(api, call.current?.id, transcript);
  const resetCards = context.reset;
  const closeout = useCloseout(api);
  const writeUp = closeout.run;
  const resetCloseout = closeout.reset;
  // Switching calls ends the earlier one.
  const callId = call.current?.id;
  useEffect(() => {
    if (signedIn) void writeUp();
  }, [signedIn, callId, writeUp]);
  useEffect(() => {
    if (!signedIn) {
      resetCards();
      resetCloseout();
    }
  }, [signedIn, resetCards, resetCloseout]);
  useEffect(() => {
    if (!signedIn) return;
    const read = () => {
      api
        .transcript()
        .then(setTranscript)
        .catch((cause) => setError(errorText(cause)));
    };
    read();
    // Words can still arrive just after listening stops.
    const timer = setInterval(read, 300);
    return () => clearInterval(timer);
  }, [api, signedIn]);

  const findCall = useCallback(
    (pick: string | null) => {
      api
        .activeCall(pick)
        .then(setCall)
        .catch(async (cause) => {
          setError(errorText(cause));
          // The lookup signs out when the workspace rejects the session.
          if ((await api.session().catch(() => undefined)) === null) {
            setSession(null);
            setCapture(idle);
            setCall(noCall);
            setTranscript(noTranscript);
          }
        });
    },
    [api],
  );

  useEffect(() => {
    if (!signedIn) return;
    findCall(null);
    const timer = setInterval(() => findCall(null), 15_000);
    return () => clearInterval(timer);
  }, [signedIn, findCall]);

  return (
    <main>
      <h1>Rigour Live</h1>
      {error && <p role="alert">{error}</p>}
      {session ? (
        <>
          <p>
            Signed in as {session.user.name}{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api.logout();
                  setSession(null);
                  setCapture(idle);
                  setCall(noCall);
                  setTranscript(noTranscript);
                  setSettings({});
                })
              }
            >
              Sign out
            </button>
          </p>
          <CallPanel state={call} onPick={findCall} />
          <QueryBar api={api} />
          {defaults && (
            <SttForm
              defaults={defaults}
              settings={settings}
              disabled={capture.running}
              onChange={setSettings}
            />
          )}
          <CapturePanel
            status={capture}
            busy={busy}
            onToggle={() =>
              run(async () => {
                setCapture(
                  await (capture.running
                    ? api.stopCapture()
                    : api.startCapture(settings)),
                );
                // Stopping ends the call. The write-up runs in the background.
                if (capture.running) void writeUp();
              })
            }
          />
          <CloseoutPanel
            state={closeout.state}
            server={session.server}
            onRetry={() => void writeUp()}
          />
          {context.error && <p role="alert">{context.error}</p>}
          <CardList
            cards={context.cards}
            queued={context.queued}
            onQueue={context.queue}
            onDismiss={context.dismiss}
          />
          <TranscriptPanel transcript={transcript} />
        </>
      ) : (
        <LoginForm
          busy={busy}
          awaitingBrowser={awaitingBrowser}
          onBrowserSignIn={(server) =>
            run(async () => {
              await api.startBrowserLogin(server);
              setAwaitingBrowser(true);
            })
          }
          onCompleteBrowserSignIn={(callbackUrl) =>
            run(async () => {
              const next = await api.completeBrowserLogin(callbackUrl);
              setAwaitingBrowser(false);
              setSession(next);
            })
          }
          onSubmit={(server, email, password) =>
            run(async () => {
              setAwaitingBrowser(false);
              setSession(await api.login(server, email, password));
            })
          }
        />
      )}
    </main>
  );
}
