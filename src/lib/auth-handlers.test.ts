import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { POST as resendVerification } from "@/app/api/auth/resend-verification/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as verifyEmail } from "@/app/api/auth/verify-email/route";
import {
  createOpaqueToken,
  hashPassword,
  SESSION_COOKIE,
  verifyPassword,
} from "./auth";

const store = vi.hoisted(() => ({
  createFirstUser: vi.fn(),
  createHostedUser: vi.fn(),
  createSession: vi.fn(),
  findUserForLogin: vi.fn(),
  findSessionUser: vi.fn(),
  consumeVerificationToken: vi.fn(),
  issueVerificationToken: vi.fn(),
  issuePasswordResetToken: vi.fn(),
  consumePasswordResetToken: vi.fn(),
  revokeSessionByToken: vi.fn(),
}));
const { createFirstUser, findUserForLogin, findSessionUser } = store;
const sendVerificationEmail = vi.hoisted(() => vi.fn());
const sendPasswordResetEmail = vi.hoisted(() => vi.fn());
vi.mock("./auth-store", () => store);
vi.mock("./audit", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("./email", () => ({ sendVerificationEmail, sendPasswordResetEmail }));

const user = {
  id: "7269676f-7572-4000-8000-000000000001",
  email: "alex@rigour.example",
  name: "Alex Rivera",
};
const token = createOpaqueToken();
const workspace = { id: "workspace-id", name: "Team", slug: "team-unique" };
const sessionUser = {
  ...user,
  workspaceId: workspace.id,
  role: "owner",
  emailVerifiedAt: new Date(),
};
const password = "a test passphrase";

describe("password reset", () => {
  it("normalizes the email and returns the same response for sent and unknown addresses", async () => {
    vi.stubEnv("APP_URL", "https://rigour.example");
    store.issuePasswordResetToken
      .mockResolvedValueOnce({ user, token })
      .mockResolvedValueOnce(null);
    const sent = await forgotPassword(
      post("forgot-password", { email: ` ${user.email.toUpperCase()} ` }),
    );
    const unknown = await forgotPassword(
      post("forgot-password", { email: "unknown@example.test" }),
    );
    expect(store.issuePasswordResetToken).toHaveBeenNthCalledWith(
      1,
      user.email,
    );
    expect(sendPasswordResetEmail).toHaveBeenCalledExactlyOnceWith({
      to: user.email,
      name: user.name,
      resetUrl: `https://rigour.example/reset-password?token=${token}`,
    });
    expect(sent.status).toBe(200);
    expect(unknown.status).toBe(200);
    const expected = {
      ok: true,
      message:
        "If an account exists for that email, we’ve sent a password reset link.",
    };
    expect(await sent.json()).toEqual(expected);
    expect(await unknown.json()).toEqual(expected);
  });

  it("rejects invalid emails and returns 503 on delivery failure", async () => {
    vi.stubEnv("APP_URL", "");
    expect(
      (await forgotPassword(post("forgot-password", { email: "invalid" })))
        .status,
    ).toBe(400);
    expect(store.issuePasswordResetToken).not.toHaveBeenCalled();
    store.issuePasswordResetToken.mockResolvedValueOnce({ user, token });
    sendPasswordResetEmail.mockRejectedValueOnce(
      new Error("delivery unavailable"),
    );
    expect(
      (await forgotPassword(post("forgot-password", { email: user.email })))
        .status,
    ).toBe(503);
    expect(sendPasswordResetEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        resetUrl: `http://localhost/reset-password?token=${token}`,
      }),
    );
  });

  it.each([undefined, "short", "é".repeat(65)])(
    "rejects invalid passwords before consuming a token (%j)",
    async (password) => {
      expect(
        (await resetPassword(post("reset-password", { token, password })))
          .status,
      ).toBe(400);
      expect(store.consumePasswordResetToken).not.toHaveBeenCalled();
    },
  );

  it("returns 400 without clearing the cookie when the link is missing or expired", async () => {
    const missing = await resetPassword(post("reset-password", { password }));
    expect(store.consumePasswordResetToken).not.toHaveBeenCalled();
    store.consumePasswordResetToken.mockResolvedValueOnce(false);
    const expired = await resetPassword(
      post("reset-password", { token, password }),
    );
    for (const response of [missing, expired]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "This password reset link is invalid or has expired.",
      });
      expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    }
  });

  it("passes the new password hash to the store and expires the session cookie", async () => {
    store.consumePasswordResetToken.mockResolvedValueOnce(true);
    const response = await resetPassword(
      post("reset-password", { token, password }, "https:"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({
      value: "",
      maxAge: 0,
      path: "/",
      httpOnly: true,
      secure: true,
    });
    expect(store.consumePasswordResetToken).toHaveBeenCalledExactlyOnceWith(
      token,
      expect.any(Function),
    );
    expect(
      await verifyPassword(
        password,
        await store.consumePasswordResetToken.mock.calls[0][1](),
      ),
    ).toBe(true);
  });
});

function post(
  path: string,
  body?: object,
  protocol = "http:",
  headers: Record<string, string> = {},
) {
  return new NextRequest(`${protocol}//localhost/api/auth/${path}`, {
    method: "POST",
    body: body && JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
});
afterEach(() => vi.unstubAllEnvs());

describe("auth routes", () => {
  it("normalizes signup details and sets an HTTP-only cookie without revealing the password hash", async () => {
    createFirstUser.mockResolvedValue({ user, token });
    const response = await signup(
      post("signup", {
        name: "  Alex Rivera  ",
        email: "  ALEX@rigour.example  ",
        password,
      }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ user });
    expect(createFirstUser).toHaveBeenCalledWith({
      name: user.name,
      email: user.email,
      passwordHash: expect.stringMatching(/^scrypt:/),
    });
    const cookie = response.cookies.get(SESSION_COOKIE)!;
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
    });
    expect(cookie.value).toBe(token);
  });

  it("rejects invalid signup or a closed workspace", async () => {
    expect(
      (await signup(post("signup", { email: user.email, password }))).status,
    ).toBe(400);
    expect(createFirstUser).not.toHaveBeenCalled();
    createFirstUser.mockResolvedValue(null);
    expect(
      (
        await signup(
          post("signup", { name: user.name, email: user.email, password }),
        )
      ).status,
    ).toBe(409);
  });

  it("rejects non-JSON form requests", async () => {
    const request = new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      body: "email=test",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect((await login(request)).status).toBe(415);
    expect(findUserForLogin).not.toHaveBeenCalled();
  });

  it("signs in a valid user behind an HTTPS proxy and strips the hash", async () => {
    store.createSession.mockResolvedValue(token);
    findUserForLogin.mockResolvedValue({
      ...user,
      passwordHash: await hashPassword(password),
    });
    const response = await login(
      post("login", { email: user.email, password }, "http:", {
        "x-forwarded-proto": "https",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user });
    expect(response.cookies.get(SESSION_COOKIE)?.secure).toBe(true);
  });

  it("rejects absent or seeded demo users without setting a cookie", async () => {
    findUserForLogin
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...user, passwordHash: "!" });
    for (const response of await Promise.all([
      login(post("login", { email: user.email, password })),
      login(post("login", { email: user.email, password })),
    ])) {
      expect(response.status).toBe(401);
      expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    }
  });

  it("rejects an absent or deleted session and returns an existing user", async () => {
    const url = "http://localhost/api/auth/me";
    expect((await me(new NextRequest(url))).status).toBe(401);
    const request = new NextRequest(url, {
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
      },
    });
    findSessionUser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sessionUser);
    expect((await me(request)).status).toBe(401);
    const response = await me(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        ...sessionUser,
        emailVerifiedAt: sessionUser.emailVerifiedAt.toISOString(),
      },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("revokes the session and expires the cookie at its original path on logout", async () => {
    const response = await logout(
      post("logout", undefined, "https:", {
        cookie: `${SESSION_COOKIE}=${token}`,
      }),
    );
    expect(response.status).toBe(204);
    expect(store.revokeSessionByToken).toHaveBeenCalledWith(token);
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({
      maxAge: 0,
      value: "",
      path: "/",
      httpOnly: true,
      secure: true,
    });
  });

  it("fails closed when the session database is unavailable", async () => {
    findUserForLogin.mockRejectedValue(new Error("unavailable"));
    expect(
      (await login(post("login", { email: user.email, password }))).status,
    ).toBe(503);
    expect(store.createSession).not.toHaveBeenCalled();
  });
});

describe("hosted verification", () => {
  beforeEach(() => {
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    vi.stubEnv("APP_URL", "https://rigour.example");
  });

  it("creates a workspace and sends verification without signing in", async () => {
    store.createHostedUser
      .mockResolvedValueOnce({ user, workspace, token })
      .mockResolvedValueOnce(null);
    const input = {
      name: user.name,
      email: user.email,
      password,
      workspaceName: " Team ",
    };
    const response = await signup(post("signup", input));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      user,
      workspace,
      verificationRequired: true,
      verificationEmailSent: true,
    });
    expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(store.createHostedUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: user.email }),
      "Team",
    );
    expect(sendVerificationEmail).toHaveBeenCalledWith({
      to: user.email,
      name: user.name,
      verifyUrl: `https://rigour.example/verify-email?token=${token}`,
    });
    expect((await signup(post("signup", input))).status).toBe(409);
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("reports a delivery failure without rolling back signup", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      store.createHostedUser.mockResolvedValueOnce({ user, workspace, token });
      sendVerificationEmail.mockRejectedValueOnce(
        new Error("provider unavailable"),
      );
      const response = await signup(
        post("signup", { name: user.name, email: user.email, password }),
      );
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({
        user,
        workspace,
        verificationRequired: true,
        verificationEmailSent: false,
      });
      expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });

  it("reports a resend delivery failure without disclosing provider details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      store.issueVerificationToken.mockResolvedValueOnce({ user, token });
      sendVerificationEmail.mockRejectedValueOnce(
        new Error("private provider details"),
      );
      const response = await resendVerification(
        post("resend-verification", { email: user.email }),
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "Could not send the verification email. Try again in a minute.",
      });
    } finally {
      log.mockRestore();
    }
  });

  it("requires verification before login and accepts an unused link", async () => {
    const passwordHash = await hashPassword(password);
    findUserForLogin.mockResolvedValueOnce({
      ...user,
      passwordHash,
      emailVerifiedAt: null,
    });
    const blocked = await login(post("login", { email: user.email, password }));
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({
      error: "Verify your email address before signing in.",
    });
    expect(store.createSession).not.toHaveBeenCalled();
    expect((await verifyEmail(post("verify-email", {}))).status).toBe(400);
    store.consumeVerificationToken
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    expect((await verifyEmail(post("verify-email", { token }))).status).toBe(
      200,
    );
    expect((await verifyEmail(post("verify-email", { token }))).status).toBe(
      400,
    );
    findUserForLogin.mockResolvedValueOnce({ ...sessionUser, passwordHash });
    store.createSession.mockResolvedValueOnce(token);
    const success = await login(post("login", { email: user.email, password }));
    expect(success.status).toBe(200);
    expect(success.cookies.get(SESSION_COOKIE)?.value).toBe(token);
  });

  it("returns the same resend response for known and unknown addresses", async () => {
    vi.stubEnv("APP_URL", "");
    store.issueVerificationToken
      .mockResolvedValueOnce({ user, token })
      .mockResolvedValueOnce(null);
    const sent = await resendVerification(
      post("resend-verification", { email: user.email }),
    );
    const unknown = await resendVerification(
      post("resend-verification", { email: "unknown@example.test" }),
    );
    expect(sent.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await sent.json()).toEqual(await unknown.json());
    expect(sendVerificationEmail).toHaveBeenCalledExactlyOnceWith({
      to: user.email,
      name: user.name,
      verifyUrl: `http://localhost/verify-email?token=${token}`,
    });
    expect(
      (await resendVerification(post("resend-verification", { email: "" })))
        .status,
    ).toBe(400);
  });
});
