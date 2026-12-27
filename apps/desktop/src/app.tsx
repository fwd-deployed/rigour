import { type FormEvent, useEffect, useState } from "react";
import {
  type Bridge,
  type CaptureStatus,
  errorText,
  type Session,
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
        {status.mock && " (test audio)"}. Audio stays in memory and is never
        saved.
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

const idle: CaptureStatus = { running: false, mock: false, sources: [] };

export function App({ api }: { api: Bridge }) {
  const [session, setSession] = useState<Session | null>(null);
  const [capture, setCapture] = useState(idle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
                })
              }
            >
              Sign out
            </button>
          </p>
          <CapturePanel
            status={capture}
            busy={busy}
            onToggle={() =>
              run(async () => {
                setCapture(
                  await (capture.running
                    ? api.stopCapture()
                    : api.startCapture()),
                );
              })
            }
          />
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
