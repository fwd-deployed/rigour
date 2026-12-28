import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/login/route";
import { findUserForLogin } from "./auth-store";
import {
  checkRateLimit,
  rateLimitResponse,
  resetRateLimits,
} from "./rate-limit";

vi.mock("./auth-store", () => ({
  findUserForLogin: vi.fn(async () => null),
}));

vi.mock("./auth", async (load) => ({
  ...(await load<typeof import("./auth")>()),
  verifyPassword: async () => false,
}));

afterEach(() => {
  resetRateLimits();
  vi.useRealTimers();
});

it("expires each accepted request separately without counting rejected requests", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  const check = (key = "client") =>
    checkRateLimit("test", key, { limit: 2, windowMs: 2000 });
  expect(check()).toMatchObject({ allowed: true, remaining: 1 });
  vi.setSystemTime(11_000);
  expect(check().allowed).toBe(true);
  const response = rateLimitResponse(check());
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ error: "Too many requests" });
  expect(response.headers.get("Retry-After")).toBe("1");
  expect(response.headers.get("X-RateLimit-Limit")).toBe("2");
  expect(response.headers.get("X-RateLimit-Remaining")).toBe("0");
  expect(response.headers.get("X-RateLimit-Reset")).toBe("12");
  expect(check("another client").allowed).toBe(true);
  vi.setSystemTime(12_000);
  expect(check().allowed).toBe(true);
  expect(check().allowed).toBe(false);
});

it("rejects the 21st login request from one IP without blocking another IP", async () => {
  const request = (ip: string) =>
    new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "x-real-ip": ip },
    });
  for (let i = 0; i < 20; i++)
    expect((await POST(request("192.0.2.1"))).status).toBe(415);
  expect((await POST(request("192.0.2.1"))).status).toBe(429);
  expect((await POST(request("192.0.2.2"))).status).toBe(415);
});

it("throttles normalized account attempts across IPs without blocking other accounts", async () => {
  const request = (email: string, ip: number) =>
    new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `192.0.2.${ip}`,
      },
      body: JSON.stringify({ email, password: "wrong password" }),
    });
  vi.mocked(findUserForLogin).mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    for (let i = 1; i <= 30; i++) {
      const email = i % 2 ? " target@example.test " : "TARGET@EXAMPLE.TEST";
      expect((await POST(request(email, i))).status).toBe(401);
    }
    const rejected = await POST(request("Target@Example.Test", 31));
    expect(rejected.status).toBe(429);
    expect(rejected.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(findUserForLogin).toHaveBeenCalledTimes(30);
    expect((await POST(request("other@example.test", 31))).status).toBe(401);
  } finally {
    vi.mocked(console.log).mockRestore();
  }
});
