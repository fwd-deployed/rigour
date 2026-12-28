import { eq } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { workspaces } from "@/db/schema";
import { type WorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";

export async function indexApprovedCloseouts(db: Pick<WorkspaceDb, "select">) {
  const [settings] = await db
    .select({ enabled: workspaces.indexApprovedCloseouts })
    .from(workspaces)
    .where(eq(workspaces.id, resolveWorkspaceId()));
  return settings?.enabled ?? false;
}

export async function setIndexApprovedCloseouts(
  workspaceId: string,
  enabled: boolean,
) {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .update(workspaces)
    .set({ indexApprovedCloseouts: enabled, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId));
}
