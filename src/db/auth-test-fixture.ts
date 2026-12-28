import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession } from "@/lib/auth-store";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

export async function sessionCookie(
  db: NodePgDatabase<typeof schema>,
  userId: string,
) {
  const workspaceId = await getDefaultWorkspaceId(db);
  await db
    .update(schema.users)
    .set({ passwordHash: "test-fixture" })
    .where(eq(schema.users.id, userId));
  await db
    .insert(schema.workspaceMembers)
    .values({ workspaceId, userId, role: "member" })
    .onConflictDoNothing();
  const token = await createSession(userId);
  if (!token) throw new Error("Could not create the fixture session.");
  return `${SESSION_COOKIE}=${token}`;
}
