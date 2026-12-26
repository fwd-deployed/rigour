import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { GET } from "./route";

const { getDb, execute } = vi.hoisted(() => ({
  getDb: vi.fn(),
  execute: vi.fn(),
}));
vi.mock("@/db", () => ({ getDb }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/health", () => {
  it("reports a successful PostgreSQL probe without allowing caching", async () => {
    getDb.mockReturnValue({ execute });
    execute.mockResolvedValue({});
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(new PgDialect().sqlToQuery(execute.mock.calls[0][0]).sql).toBe(
      "SELECT 1",
    );
    const result = await response.json();
    expect(result).toEqual({
      app: "rigour",
      database: "connected",
      status: "ok",
      timestamp: expect.any(String),
      version: "0.1.0",
    });
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
  });

  it("does not query a database when none is configured", async () => {
    getDb.mockReturnValue(null);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      database: "not_configured",
      status: "ok",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("reports a failed probe without disclosing connection details", async () => {
    getDb.mockReturnValue({ execute });
    execute.mockRejectedValue(new Error("Connection details"));
    const response = await GET();
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      database: "error",
      status: "error",
    });
    expect(text).not.toContain("Connection details");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
