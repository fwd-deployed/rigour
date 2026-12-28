import { and, eq } from "drizzle-orm";
import { slackDeliveries } from "@/db/schema";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { slackDatabase } from "./slack-store";

/** Runs `send` unless the key was already delivered; a failure frees the key. */
export async function deliverOnce(key: string, send: () => Promise<void>) {
  const db = slackDatabase();
  const workspaceId = await getDefaultWorkspaceId(db);
  const claimed = await db
    .insert(slackDeliveries)
    .values({ workspaceId, key })
    .onConflictDoNothing()
    .returning();
  if (!claimed.length) return false;
  try {
    await send();
  } catch (cause) {
    await db
      .delete(slackDeliveries)
      .where(
        and(
          eq(slackDeliveries.workspaceId, workspaceId),
          eq(slackDeliveries.key, key),
        ),
      );
    throw cause;
  }
  return true;
}
