import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { App, CapturePanel, LoginForm } from "./app";
import { bridge, errorText, type Invoke } from "./bridge";

describe("desktop overlay UI", () => {
  it("starts on the sign-in form", () => {
    const markup = renderToStaticMarkup(
      <App api={bridge(vi.fn() as unknown as Invoke)} />,
    );
    expect(markup).toContain("Workspace URL");
    expect(markup).not.toContain("Start listening");
    expect(
      renderToStaticMarkup(<LoginForm busy onSubmit={() => {}} />),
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

  it("maps calls to Tauri commands", async () => {
    const invoke = vi.fn().mockResolvedValue(null);
    const api = bridge(invoke as Invoke);
    await api.login("https://rigour.test", "a@b.test", "secret");
    await api.startCapture();
    expect(invoke.mock.calls).toEqual([
      [
        "login",
        {
          server: "https://rigour.test",
          email: "a@b.test",
          password: "secret",
        },
      ],
      ["start_capture"],
    ]);
    expect(errorText("Nope")).toBe("Nope");
    expect(errorText(new Error("x"))).toBe("Something went wrong.");
  });
});
