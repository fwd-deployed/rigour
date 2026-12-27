import { eq } from "drizzle-orm";
import { slackDeliveries } from "@/db/schema";
import { slackDatabase } from "./slack-store";

/** Runs `send` unless the key was already delivered; a failure frees the key. */
export async function deliverOnce(key: string, send: () => Promise<void>) {
  const db = slackDatabase();
  const claimed = await db
    .insert(slackDeliveries)
    .values({ key })
    .onConflictDoNothing()
    .returning();
  if (!claimed.length) return false;
  try {
    await send();
  } catch (cause) {
    await db.delete(slackDeliveries).where(eq(slackDeliveries.key, key));
    throw cause;
  }
  return true;
}
