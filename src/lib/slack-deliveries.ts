import { slackDeliveries } from "@/db/schema";
import { resolveWorkspaceId, withActiveWorkspaceDb } from "@/db/workspaces";

/** Runs `send` unless the key was already delivered; a failure frees the key. */
export async function deliverOnce(key: string, send: () => Promise<void>) {
  return withActiveWorkspaceDb((db) =>
    db.transaction(async (tx) => {
      const claimed = await tx
        .insert(slackDeliveries)
        .values({ workspaceId: resolveWorkspaceId(), key })
        .onConflictDoNothing()
        .returning();
      if (!claimed.length) return false;
      await send();
      return true;
    }),
  );
}
