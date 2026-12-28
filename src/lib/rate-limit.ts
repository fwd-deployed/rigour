import { type NextRequest, NextResponse } from "next/server";

type RateLimit = { limit: number; windowMs: number };
type Window = { requests: number[]; expiresAt: number };

const state = globalThis as typeof globalThis & {
  rigourRateLimits?: { windows: Map<string, Window>; sweepAt: number };
};

export function checkRateLimit(
  bucket: string,
  key: string,
  { limit, windowMs }: RateLimit,
) {
  const now = Date.now();
  const { windows } = (state.rigourRateLimits ??= {
    windows: new Map<string, Window>(),
    sweepAt: now,
  });
  if (now >= state.rigourRateLimits.sweepAt) {
    for (const [id, window] of windows) {
      if (window.expiresAt <= now) windows.delete(id);
    }
    state.rigourRateLimits.sweepAt = now + 60_000;
  }
  const id = JSON.stringify([bucket, key]);
  const requests = (windows.get(id)?.requests ?? []).filter(
    (at) => at > now - windowMs,
  );
  const allowed = requests.length < limit;
  if (allowed) requests.push(now);
  windows.set(id, { requests, expiresAt: requests.at(-1)! + windowMs });
  return {
    allowed,
    limit,
    remaining: limit - requests.length,
    resetAt: requests[0] + windowMs,
  };
}

export function rateLimitResponse(result: ReturnType<typeof checkRateLimit>) {
  return NextResponse.json(
    { error: "Too many requests" },
    {
      status: 429,
      headers: {
        "Retry-After": String(
          Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)),
        ),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
        "Cache-Control": "no-store",
      },
    },
  );
}

export function clientIp(request: Request) {
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "unknown"
  );
}

export function resetRateLimits() {
  delete state.rigourRateLimits;
}

const limits = { auth: 20, ai: 30, mcp: 60, webhook: 120 };

export function rateLimited<T extends Response>(
  bucket: string,
  category: keyof typeof limits,
  handler: (request: NextRequest) => T | Promise<T>,
) {
  return (request: NextRequest) => {
    const result = checkRateLimit(bucket, clientIp(request), {
      limit: limits[category],
      windowMs: 60_000,
    });
    return result.allowed ? handler(request) : rateLimitResponse(result);
  };
}
