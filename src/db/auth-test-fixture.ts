import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession, type WorkspaceRole } from "@/lib/auth-store";
import * as schema from "./schema";
import { getDefaultWorkspaceId } from "./workspaces";

export async function sessionCookie(
  db: NodePgDatabase<typeof schema>,
  userId: string,
  role?: WorkspaceRole,
) {
  const workspaceId = await getDefaultWorkspaceId(db);
  await db
    .update(schema.users)
    .set({ passwordHash: "test-fixture" })
    .where(eq(schema.users.id, userId));
  const membership = db
    .insert(schema.workspaceMembers)
    .values({ workspaceId, userId, role: role ?? "member" });
  if (role) {
    await membership.onConflictDoUpdate({
      target: [
        schema.workspaceMembers.workspaceId,
        schema.workspaceMembers.userId,
      ],
      set: { role },
    });
  } else {
    await membership.onConflictDoNothing();
  }
  const token = await createSession(userId);
  if (!token) throw new Error("Could not create the fixture session.");
  return `${SESSION_COOKIE}=${token}`;
}
