import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  addCards,
  App,
  CallPanel,
  CardList,
  CapturePanel,
  LoginForm,
  SttForm,
  TranscriptPanel,
} from "./app";
import { CloseoutPanel } from "./closeout";
import { AnswerView, isQueryShortcut } from "./query-bar";
import { bridge, errorText, type Invoke } from "./bridge";

describe("desktop overlay UI", () => {
  it("starts on the sign-in form", () => {
    const markup = renderToStaticMarkup(
      <App api={bridge(vi.fn() as unknown as Invoke)} />,
    );
    expect(markup).toContain("Workspace URL");
    expect(markup).toContain("Sign in with browser (Google / SSO)");
    expect(markup).not.toContain("Start listening");
    expect(
      renderToStaticMarkup(
        <LoginForm
          busy
          awaitingBrowser
          onBrowserSignIn={() => {}}
          onSubmit={() => {}}
        />,
      ),
    ).toContain('<button disabled="">Sign in</button>');
  });

  it("shows capture levels, errors, and test audio", () => {
    const markup = renderToStaticMarkup(
      <CapturePanel
        busy={false}
        onToggle={() => {}}
        status={{
          running: true,
          mock: true,
          sources: [
            { name: "microphone", level: 0.5, frames: 10, error: null },
            { name: "system", level: 0, frames: 0, error: "Denied" },
          ],
        }}
      />,
    );
    expect(markup).toContain("Listening (test audio)");
    expect(markup).toContain('value="0.5"');
    expect(markup).toContain("Denied");
    expect(markup).toContain("Stop listening");
  });

  it("shows the bound call and offers the others", () => {
    const call = (id: string, useCase: boolean) => ({
      id,
      title: `${id} sync`,
      attending: true,
      account: { id: "a", name: `${id} account` },
      useCase: useCase ? { id: "u", title: "Evals", stage: "Building" } : null,
    });
    const calls = [call("first", true), call("second", false)];
    const markup = renderToStaticMarkup(
      <CallPanel state={{ calls, current: calls[0] }} onPick={() => {}} />,
    );
    expect(markup).toContain("first account</strong> · Evals (Building)");
    expect(markup).toContain("second account: second sync");
    expect(markup).not.toContain("first account: first sync");
    expect(
      renderToStaticMarkup(
        <CallPanel state={{ calls: [], current: null }} onPick={() => {}} />,
      ),
    ).toContain("No current call");
  });

  it("offers local Whisper or Deepgram, and marks interim words", () => {
    const form = (provider: "whisper" | "deepgram" | "mock") =>
      renderToStaticMarkup(
        <SttForm
          defaults={{
            provider,
            whisperUrl: "http://127.0.0.1:8080/inference",
            hasDeepgramKey: true,
          }}
          settings={{}}
          disabled={false}
          onChange={() => {}}
        />,
      );
    expect(form("whisper")).toContain(
      'value="http://127.0.0.1:8080/inference"',
    );
    expect(form("deepgram")).toContain("Using DEEPGRAM_API_KEY");
    expect(form("mock")).toContain("Test transcription");

    const markup = renderToStaticMarkup(
      <TranscriptPanel
        transcript={{
          errors: ["Lost the connection"],
          entries: [
            { id: 1, source: "system", text: "Is it private?", isFinal: true },
            { id: 2, source: "microphone", text: "Yes", isFinal: false },
          ],
        }}
      />,
    );
    expect(markup).toContain("Them:</strong> Is it private?");
    expect(markup).toContain('class="interim"><strong>You:');
    expect(markup).toContain("Lost the connection");
  });

  it("keeps cards in place and offers to queue scope warnings", () => {
    const card = (id: string, body = id) => ({
      id,
      kind: "scope",
      title: id,
      body,
      ask: { title: id },
    });
    const shown = addCards([card("a")], [card("b"), card("a", "newer")]);
    expect(shown.map(({ id, body }) => [id, body])).toEqual([
      ["b", "b"],
      ["a", "newer"],
    ]);
    const many = Array.from({ length: 9 }, (_, index) => card(`${index}`));
    expect(addCards([], many)).toHaveLength(6);

    const markup = renderToStaticMarkup(
      <CardList
        cards={[card("new"), card("done")]}
        queued={{ done: "saved" }}
        onQueue={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(markup).toContain(">Queue as Ask<");
    expect(markup).toContain('disabled="">Queued as Ask<');
    expect(markup).toContain('aria-label="Dismiss new"');
  });

  it("recognises the query shortcut for each platform", () => {
    const press = { code: "Space", shiftKey: true };
    const meta = { ...press, metaKey: true, ctrlKey: false };
    const ctrl = { ...press, metaKey: false, ctrlKey: true };
    expect(isQueryShortcut(meta, true)).toBe(true);
    expect(isQueryShortcut(ctrl, true)).toBe(false);
    expect(isQueryShortcut(ctrl, false)).toBe(true);
    expect(isQueryShortcut({ ...ctrl, shiftKey: false }, false)).toBe(false);
  });

  it("shows a cited answer and the state of a write-up", () => {
    const answer = renderToStaticMarkup(
      <AnswerView
        answer={{
          answer: "Production uses PrivateLink [1].",
          citations: [
            { number: 1, sourceType: "deployment", excerpt: "PrivateLink" },
          ],
        }}
      />,
    );
    expect(answer).toContain("PrivateLink [1].");
    expect(answer).toContain("[1] PrivateLink");
    const panel = (state: Parameters<typeof CloseoutPanel>[0]["state"]) =>
      renderToStaticMarkup(
        <CloseoutPanel
          state={state}
          server="https://rigour.example"
          onRetry={() => {}}
        />,
      );
    expect(panel({ status: "idle" })).toBe("");
    expect(panel({ status: "ready", items: 3 })).toContain("/closeouts");
    expect(panel({ status: "failed", error: "Offline." })).toContain(
      "Retry closeout",
    );
  });

  it("maps calls to Tauri commands", async () => {
    const invoke = vi.fn().mockResolvedValue(null);
    const api = bridge(invoke as Invoke);
    await api.login("https://rigour.test", "a@b.test", "secret");
    await api.startBrowserLogin("https://rigour.test");
    await api.completeBrowserLogin("rigour://auth/callback?code=abc&state=xyz");
    await api.startCapture({ provider: "deepgram" });
    await api.activeCall("event");
    await api.quickQuery("retry limit?");
    await api.closeOut();
    await api.contextCards(true);
    await api.queueAsk({ title: "SCIM" });
    expect(invoke.mock.calls).toEqual([
      [
        "login",
        {
          server: "https://rigour.test",
          email: "a@b.test",
          password: "secret",
        },
      ],
      ["start_browser_login", { server: "https://rigour.test" }],
      [
        "complete_browser_login",
        { callbackUrl: "rigour://auth/callback?code=abc&state=xyz" },
      ],
      ["start_capture", { settings: { provider: "deepgram" } }],
      ["active_call", { pick: "event" }],
      ["quick_query", { question: "retry limit?" }],
      ["close_out"],
      ["context_cards", { model: true }],
      ["queue_ask", { ask: { title: "SCIM" } }],
    ]);
    expect(errorText("Nope")).toBe("Nope");
    expect(errorText(new Error("x"))).toBe("Something went wrong.");
  });
});
