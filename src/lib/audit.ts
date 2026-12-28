import { desc } from "drizzle-orm";
import { auditLogs } from "@/db/schema";
import { withWorkspaceDb } from "@/db/workspaces";
import { getExtensions, type AuditEvent } from "./extensions/registry";

export function recordAuditEvent(event: AuditEvent) {
  return getExtensions().audit.record(event);
}

export function listAuditEvents(workspaceId: string) {
  return withWorkspaceDb(workspaceId, (db) =>
    db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(100),
  );
}
