export type DatabaseStatus = "connected" | "not_configured" | "error";

export type HealthResponse = {
  status: "ok";
  app: "rigour";
  version: string;
  timestamp: string;
};

type CheckFailure = "error" | "skipped";

export type ReadinessResponse = Omit<HealthResponse, "status"> & {
  status: "ok" | "error";
  checks: {
    database: DatabaseStatus;
    pgvector: "installed" | "missing" | CheckFailure;
    migrations: "applied" | "pending" | CheckFailure;
    worker: "fresh" | "missing" | "stale" | CheckFailure;
  };
};
