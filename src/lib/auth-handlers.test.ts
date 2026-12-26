import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import {
  createSessionToken,
  hashPassword,
  readSessionToken,
  SESSION_COOKIE,
} from "./auth";

const { createFirstUser, findUserForLogin, findWorkspaceUser } = vi.hoisted(
  () => ({
    createFirstUser: vi.fn(),
    findUserForLogin: vi.fn(),
    findWorkspaceUser: vi.fn(),
  }),
);
vi.mock("./auth-store", () => ({
  createFirstUser,
  findUserForLogin,
  findWorkspaceUser,
}));

const user = {
  id: "7269676f-7572-4000-8000-000000000001",
  email: "alex@rigour.example",
  name: "Alex Rivera",
};
const secret = "test-only session key with 32 bytes";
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
  vi.stubEnv("SESSION_SECRET", secret);
});
afterEach(() => vi.unstubAllEnvs());

describe("auth routes", () => {
  it("normalizes signup details and sets an HTTP-only cookie without revealing the password hash", async () => {
    createFirstUser.mockResolvedValue(user);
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
    expect(readSessionToken(cookie.value, secret)).toBe(user.id);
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
        cookie: `${SESSION_COOKIE}=${createSessionToken(user.id, secret)}`,
      },
    });
    findWorkspaceUser.mockResolvedValueOnce(null).mockResolvedValueOnce(user);
    expect((await me(request)).status).toBe(401);
    const response = await me(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("expires the cookie at its original path on logout", () => {
    const response = logout(post("logout", undefined, "https:"));
    expect(response.status).toBe(204);
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({
      maxAge: 0,
      value: "",
      path: "/",
      httpOnly: true,
      secure: true,
    });
  });

  it("fails closed when production is missing a session secret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "");
    expect(
      (await login(post("login", { email: user.email, password }))).status,
    ).toBe(503);
    expect(findUserForLogin).not.toHaveBeenCalled();
  });
});
