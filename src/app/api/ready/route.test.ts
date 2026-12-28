import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { getDb, getSystemDb, execute, systemExecute } = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSystemDb: vi.fn(),
  execute: vi.fn(),
  systemExecute: vi.fn(),
}));
vi.mock("@/db", () => ({ getDb, getSystemDb }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  getDb.mockReturnValue({ execute });
  getSystemDb.mockReturnValue({ execute: systemExecute });
  execute.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({
    rows: [{ installed: true }],
  });
  systemExecute
    .mockResolvedValueOnce({ rows: [{ applied: true }] })
    .mockResolvedValue({ rows: [{ fresh: true }] });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/ready", () => {
  it("reports readiness only after checking each dependency", async () => {
    vi.stubEnv("WORKER_HEARTBEAT_MAX_AGE_SECONDS", "60");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(execute.mock.calls[0][0]).sql).toBe("SELECT 1");
    expect(dialect.sqlToQuery(execute.mock.calls[1][0]).sql).toContain(
      "pg_extension",
    );
    expect(dialect.sqlToQuery(systemExecute.mock.calls[0][0]).sql).toContain(
      "drizzle.__drizzle_migrations",
    );
    expect(dialect.sqlToQuery(systemExecute.mock.calls[1][0])).toMatchObject({
      sql: expect.stringContaining('"worker_heartbeat"'),
      params: [60],
    });
    const result = await response.json();
    expect(result).toEqual({
      app: "rigour",
      checks: {
        database: "connected",
        pgvector: "installed",
        migrations: "applied",
        worker: "fresh",
      },
      status: "ok",
      timestamp: expect.any(String),
      version: "0.1.0",
    });
    expect(new Date(result.timestamp).toISOString()).toBe(result.timestamp);
  });

  it("does not query a database when none is configured", async () => {
    getDb.mockReturnValue(null);
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      checks: { database: "not_configured", worker: "skipped" },
      status: "error",
    });
    expect(execute).not.toHaveBeenCalled();
    expect(getSystemDb).not.toHaveBeenCalled();
  });

  it("reports a failed probe without disclosing connection details", async () => {
    execute.mockReset().mockRejectedValue(new Error("Connection details"));
    const response = await GET();
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      checks: {
        database: "error",
        pgvector: "skipped",
        migrations: "skipped",
        worker: "skipped",
      },
      status: "error",
    });
    expect(text).not.toContain("Connection details");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "Connection details",
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["missing", []],
    ["stale", [{ fresh: false }]],
  ])("returns 503 when the worker heartbeat is %s", async (worker, rows) => {
    systemExecute.mockResolvedValue({ rows });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      checks: { database: "connected", worker },
      status: "error",
    });
  });

  it("reports pgvector and migrations separately when they are not applied", async () => {
    execute.mockResolvedValue({ rows: [{ installed: false }] });
    systemExecute
      .mockReset()
      .mockResolvedValueOnce({ rows: [{ applied: false }] })
      .mockRejectedValueOnce(new Error("Heartbeat table does not exist"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      checks: {
        database: "connected",
        pgvector: "missing",
        migrations: "pending",
        worker: "error",
      },
    });
  });
});
