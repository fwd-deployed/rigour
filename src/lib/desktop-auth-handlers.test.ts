import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as exchange } from "@/app/api/auth/desktop/exchange/route";
import { GET as start } from "@/app/api/auth/desktop/start/route";
import { createOpaqueToken, SESSION_COOKIE } from "./auth";
import {
  DESKTOP_CALLBACK_URI,
  DESKTOP_FLOW_COOKIE,
} from "./desktop-auth-handlers";
import { computeCodeChallenge } from "./desktop-auth-store";

vi.mock("./audit", () => ({ recordAuditEvent: vi.fn() }));

const authStore = vi.hoisted(() => ({
  findSessionUser: vi.fn(),
}));
const desktopStore = vi.hoisted(() => ({
  issueDesktopAuthCode: vi.fn(),
  exchangeDesktopAuthCode: vi.fn(),
}));

vi.mock("./auth-store", () => authStore);
vi.mock("./desktop-auth-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./desktop-auth-store")>();
  return {
    ...actual,
    issueDesktopAuthCode: desktopStore.issueDesktopAuthCode,
    exchangeDesktopAuthCode: desktopStore.exchangeDesktopAuthCode,
  };
});

const user = {
  id: "7269676f-7572-4000-8000-000000000001",
  email: "alex@rigour.example",
  name: "Alex Rivera",
};
const sessionUser = {
  ...user,
  workspaceId: "7269676f-7572-4000-8000-000000000010",
  role: "owner" as const,
  emailVerifiedAt: new Date(),
};

const verifier = createOpaqueToken();
const challenge = computeCodeChallenge(verifier);
const state = createOpaqueToken();
const sessionToken = createOpaqueToken();

describe("desktop PKCE auth handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("APP_URL", "https://rigour.example");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects missing or non-S256 PKCE parameters", async () => {
    const missing = await start(
      new NextRequest("https://rigour.example/api/auth/desktop/start"),
    );
    expect(missing.status).toBe(400);

    const plain = await start(
      new NextRequest(
        `https://rigour.example/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=plain&state=${state}`,
      ),
    );
    expect(plain.status).toBe(400);

    const badState = await start(
      new NextRequest(
        `https://rigour.example/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=short`,
      ),
    );
    expect(badState.status).toBe(400);
  });

  it("redirects unauthenticated browsers to /login with the desktop flow cookie", async () => {
    authStore.findSessionUser.mockResolvedValue(null);
    const response = await start(
      new NextRequest(
        `https://rigour.example/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
      ),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://rigour.example/login",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cookie = response.cookies.get(DESKTOP_FLOW_COOKIE);
    expect(cookie?.value).toBe(`${challenge}.${state}`);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.path).toBe("/");
  });

  it("issues an auth code and redirects authenticated users to rigour://auth/callback", async () => {
    authStore.findSessionUser.mockResolvedValue(sessionUser);
    desktopStore.issueDesktopAuthCode.mockResolvedValue("desktop-code-123");

    const response = await start(
      new NextRequest(
        `https://rigour.example/api/auth/desktop/start?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
        { headers: { cookie: `${SESSION_COOKIE}=${sessionToken}` } },
      ),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith(`${DESKTOP_CALLBACK_URI}?`)).toBe(true);
    const callback = new URL(location);
    expect(callback.searchParams.get("code")).toBe("desktop-code-123");
    expect(callback.searchParams.get("state")).toBe(state);
    expect(desktopStore.issueDesktopAuthCode).toHaveBeenCalledWith(
      sessionUser.id,
      sessionUser.workspaceId,
      challenge,
    );
    expect(response.cookies.get(DESKTOP_FLOW_COOKIE)?.value).toBe("");
  });

  it("resumes from the desktop flow cookie after browser login or SSO", async () => {
    authStore.findSessionUser.mockResolvedValue(sessionUser);
    desktopStore.issueDesktopAuthCode.mockResolvedValue("resumed-code-456");

    const response = await start(
      new NextRequest("https://rigour.example/api/auth/desktop/start", {
        headers: {
          cookie: `${SESSION_COOKIE}=${sessionToken}; ${DESKTOP_FLOW_COOKIE}=${challenge}.${state}`,
        },
      }),
    );

    expect(response.status).toBe(303);
    const callback = new URL(response.headers.get("location") ?? "");
    expect(callback.protocol).toBe("rigour:");
    expect(callback.searchParams.get("code")).toBe("resumed-code-456");
    expect(callback.searchParams.get("state")).toBe(state);
  });

  it("exchanges a valid PKCE code and verifier for a session cookie", async () => {
    const newSession = createOpaqueToken();
    desktopStore.exchangeDesktopAuthCode.mockResolvedValue({
      user,
      workspaceId: sessionUser.workspaceId,
      token: newSession,
    });

    const response = await exchange(
      new NextRequest("https://rigour.example/api/auth/desktop/exchange", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: "auth-code-token",
          code_verifier: verifier,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ user });
    const cookie = response.cookies.get(SESSION_COOKIE);
    expect(cookie?.value).toBe(newSession);
    expect(cookie?.httpOnly).toBe(true);
  });

  it("rejects malformed or invalid PKCE exchanges", async () => {
    const bad = await exchange(
      new NextRequest("https://rigour.example/api/auth/desktop/exchange", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "abc", code_verifier: "too-short" }),
      }),
    );
    expect(bad.status).toBe(400);

    desktopStore.exchangeDesktopAuthCode.mockResolvedValue(null);
    const denied = await exchange(
      new NextRequest("https://rigour.example/api/auth/desktop/exchange", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: createOpaqueToken(),
          code_verifier: verifier,
        }),
      }),
    );
    expect(denied.status).toBe(401);
  });
});
