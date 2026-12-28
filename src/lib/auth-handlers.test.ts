import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { POST as resendVerification } from "@/app/api/auth/resend-verification/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as verifyEmail } from "@/app/api/auth/verify-email/route";
import { createOpaqueToken, hashPassword, SESSION_COOKIE } from "./auth";

const store = vi.hoisted(() => ({
  createFirstUser: vi.fn(),
  createHostedUser: vi.fn(),
  createSession: vi.fn(),
  findUserForLogin: vi.fn(),
  findSessionUser: vi.fn(),
  consumeVerificationToken: vi.fn(),
  issueVerificationToken: vi.fn(),
  revokeSessionByToken: vi.fn(),
}));
const { createFirstUser, findUserForLogin, findSessionUser } = store;
const sendVerificationEmail = vi.hoisted(() => vi.fn());
vi.mock("./auth-store", () => store);
vi.mock("./email", () => ({ sendVerificationEmail }));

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
  emailVerifiedAt: new Date(),
};
const password = "a test passphrase";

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
