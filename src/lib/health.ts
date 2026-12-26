export type DatabaseStatus = "connected" | "not_configured" | "error";

export type HealthResponse = {
  status: "ok" | "error";
  app: "rigour";
  version: string;
  database: DatabaseStatus;
  timestamp: string;
};
