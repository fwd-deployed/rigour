import { eq } from "drizzle-orm";
import { getDb } from "./index";
import { workspaces } from "./schema";

export async function getDefaultWorkspaceId(
  db: Pick<NonNullable<ReturnType<typeof getDb>>, "select"> | null = getDb(),
) {
  if (!db) throw new Error("Database unavailable");
  const [workspace] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.slug, "default"));
  if (!workspace)
    throw new Error("Default workspace missing. Apply database migrations.");
  return workspace.id;
}
