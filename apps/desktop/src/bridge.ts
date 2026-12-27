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

export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export function bridge(invoke: Invoke) {
  return {
    login: (server: string, email: string, password: string) =>
      invoke<Session>("login", { server, email, password }),
    session: () => invoke<Session | null>("session"),
    logout: () => invoke<void>("logout"),
    startCapture: () => invoke<CaptureStatus>("start_capture"),
    stopCapture: () => invoke<CaptureStatus>("stop_capture"),
    captureStatus: () => invoke<CaptureStatus>("capture_status"),
  };
}

export type Bridge = ReturnType<typeof bridge>;

export const errorText = (cause: unknown) =>
  typeof cause === "string" ? cause : "Something went wrong.";
