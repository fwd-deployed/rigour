import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/login/route";
import {
  checkRateLimit,
  rateLimitResponse,
  resetRateLimits,
} from "./rate-limit";

vi.mock("@/lib/auth-handlers", () => ({
  login: () => Response.json({ ok: true }),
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
    expect((await POST(request("192.0.2.1"))).status).toBe(200);
  expect((await POST(request("192.0.2.1"))).status).toBe(429);
  expect((await POST(request("192.0.2.2"))).status).toBe(200);
});
