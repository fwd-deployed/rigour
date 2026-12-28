import { desc } from "drizzle-orm";
import { auditLogs } from "@/db/schema";
import { withWorkspaceDb } from "@/db/workspaces";
import { getExtensions, type AuditEvent } from "./extensions/registry";

export async function recordAuditEvent(event: AuditEvent) {
  try {
    await getExtensions().audit.record(event);
  } catch {
    console.error("Audit sink failed to record event:", event.action);
  }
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
