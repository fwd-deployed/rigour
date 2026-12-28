import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { getDb, getSystemDb } = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSystemDb: vi.fn(),
}));
vi.mock("@/db", () => ({ getDb, getSystemDb }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/health", () => {
  it("reports liveness without querying PostgreSQL or allowing caching", async () => {
    getDb.mockImplementation(() => {
      throw new Error("PostgreSQL is down");
    });
    getSystemDb.mockImplementation(() => {
      throw new Error("PostgreSQL is down");
    });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getDb).not.toHaveBeenCalled();
    expect(getSystemDb).not.toHaveBeenCalled();
    const result = await response.json();
    expect(result).toEqual({
      app: "rigour",
      status: "ok",
      timestamp: expect.any(String),
      version: "0.1.0",
    });
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
  });
});
