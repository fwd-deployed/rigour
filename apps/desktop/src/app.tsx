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
  type CaptureStatus,
  errorText,
  type Provider,
  type Session,
  type SttDefaults,
  type SttSettings,
  type Transcript,
} from "./bridge";

const labels = { microphone: "Microphone", system: "System audio" };

export function LoginForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (server: string, email: string, password: string) => void;
}) {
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
        <input name="server" defaultValue="http://localhost:3000" required />
      </label>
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
              })
            }
          />
          <TranscriptPanel transcript={transcript} />
        </>
      ) : (
        <LoginForm
          busy={busy}
          onSubmit={(server, email, password) =>
            run(async () =>
              setSession(await api.login(server, email, password)),
            )
          }
        />
      )}
    </main>
  );
}
