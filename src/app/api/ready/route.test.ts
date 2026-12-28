import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const {
  getDb,
  getSystemDb,
  execute,
  transaction,
  migrationExecute,
  workerExecute,
} = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSystemDb: vi.fn(),
  execute: vi.fn(),
  transaction: vi.fn(),
  migrationExecute: vi.fn(),
  workerExecute: vi.fn(),
}));
vi.mock("@/db", () => ({ getDb, getSystemDb }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  getDb.mockReturnValue({ execute, transaction });
  transaction
    .mockImplementationOnce((run) => run({ execute: migrationExecute }))
    .mockImplementationOnce((run) => run({ execute: workerExecute }));
  execute.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({
    rows: [{ installed: true }],
  });
  migrationExecute.mockResolvedValue({ rows: [{ applied: true }] });
  workerExecute.mockResolvedValue({ rows: [{ fresh: true }] });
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
    for (const run of [migrationExecute, workerExecute]) {
      expect(dialect.sqlToQuery(run.mock.calls[0][0]).sql).toBe(
        "SET LOCAL ROLE rigour_app",
      );
    }
    expect(dialect.sqlToQuery(migrationExecute.mock.calls[1][0]).sql).toContain(
      "drizzle.__drizzle_migrations",
    );
    expect(dialect.sqlToQuery(workerExecute.mock.calls[1][0])).toMatchObject({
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
    workerExecute.mockResolvedValue({ rows });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      checks: { database: "connected", worker },
      status: "error",
    });
  });

  it("reports pgvector and migrations separately when they are not applied", async () => {
    execute.mockResolvedValue({ rows: [{ installed: false }] });
    migrationExecute.mockResolvedValue({ rows: [{ applied: false }] });
    workerExecute
      .mockResolvedValueOnce({})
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

  it("ignores migration records and heartbeats on a different system database", async () => {
    getSystemDb.mockReturnValue({
      execute: vi
        .fn()
        .mockResolvedValue({ rows: [{ applied: true, fresh: true }] }),
    });
    migrationExecute.mockResolvedValue({ rows: [{ applied: false }] });
    workerExecute.mockResolvedValue({ rows: [] });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      checks: {
        database: "connected",
        migrations: "pending",
        worker: "missing",
      },
    });
    expect(getSystemDb).not.toHaveBeenCalled();
  });
});
