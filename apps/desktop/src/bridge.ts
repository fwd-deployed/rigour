export type User = { id: string; email: string; name: string };
export type Session = { server: string; user: User };
export type SourceStatus = {
  name: "microphone" | "system";
  level: number;
  frames: number;
  error: string | null;
};
export type CaptureStatus = {
  running: boolean;
  mock: boolean;
  sources: SourceStatus[];
};

export type Call = {
  id: string;
  title: string;
  attending: boolean;
  account: { id: string; name: string };
  useCase: { id: string; title: string; stage: string } | null;
};
export type CallState = { calls: Call[]; current: Call | null };
export type Provider = "whisper" | "deepgram" | "mock";
export type SttDefaults = {
  provider: Provider;
  whisperUrl: string;
  hasDeepgramKey: boolean;
};
export type SttSettings = {
  provider?: Provider;
  whisperUrl?: string;
  deepgramKey?: string;
};
export type Transcript = {
  entries: {
    id: number;
    source: SourceStatus["name"];
    text: string;
    isFinal: boolean;
  }[];
  errors: string[];
};

export type Card = {
  id: string;
  kind: string;
  title: string;
  body: string;
  ask?: Record<string, unknown>;
};
export type CallCards = { callId: string; cards: Card[] };

export type Answer = {
  answer: string;
  citations: { number: number; sourceType: string; excerpt: string }[];
};
export type Closeout = { items: number; left: number };

export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export function bridge(invoke: Invoke) {
  return {
    login: (server: string, email: string, password: string) =>
      invoke<Session>("login", { server, email, password }),
    startBrowserLogin: (server: string) =>
      invoke<string>("start_browser_login", { server }),
    completeBrowserLogin: (callbackUrl: string) =>
      invoke<Session>("complete_browser_login", { callbackUrl }),
    session: () => invoke<Session | null>("session"),
    logout: () => invoke<void>("logout"),
    startCapture: (settings: SttSettings) =>
      invoke<CaptureStatus>("start_capture", { settings }),
    stopCapture: () => invoke<CaptureStatus>("stop_capture"),
    captureStatus: () => invoke<CaptureStatus>("capture_status"),
    sttDefaults: () => invoke<SttDefaults>("stt_defaults"),
    transcript: () => invoke<Transcript>("transcript"),
    quickQuery: (question: string) =>
      invoke<Answer>("quick_query", { question }),
    closeOut: () => invoke<Closeout | null>("close_out"),
    contextCards: (model: boolean) =>
      invoke<CallCards | null>("context_cards", { model }),
    queueAsk: (ask: NonNullable<Card["ask"]>) =>
      invoke<void>("queue_ask", { ask }),
    activeCall: (pick: string | null) =>
      invoke<CallState>("active_call", { pick }),
  };
}

export type Bridge = ReturnType<typeof bridge>;

export const errorText = (cause: unknown) =>
  typeof cause === "string" ? cause : "Something went wrong.";
