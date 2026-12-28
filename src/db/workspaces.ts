import { AsyncLocalStorage } from "node:async_hooks";
import { eq, sql } from "drizzle-orm";
import { isHostedMode } from "@/lib/deployment-mode";
import { getDb, getSystemDb } from "./index";
import { workspaces } from "./schema";

type RuntimeDb = NonNullable<ReturnType<typeof getDb>>;
export type WorkspaceDb = Parameters<
  Parameters<RuntimeDb["transaction"]>[0]
>[0];

const workspace = new AsyncLocalStorage<{
  id: string;
  db: WorkspaceDb;
  active: boolean;
}>();

function activeWorkspace() {
  const current = workspace.getStore();
  if (current && !current.active)
    throw new Error("Workspace database transaction has ended.");
  return current;
}

export function getCurrentWorkspaceId() {
  return activeWorkspace()?.id;
}

export function resolveWorkspaceId() {
  const id = getCurrentWorkspaceId();
  if (!id) throw new Error("A workspace database context is required.");
  return id;
}

/** Runs work outside the current workspace transaction context (e.g. deferred jobs). */
export function runDetached<T>(fn: () => T): T {
  return workspace.exit(fn);
}

export async function getDefaultWorkspaceId(
  db: Pick<RuntimeDb, "select"> | null = getSystemDb(),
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

export async function withWorkspaceDb<T>(
  workspaceId: string,
  fn: (db: WorkspaceDb) => Promise<T>,
): Promise<T> {
  const current = activeWorkspace();
  if (current) {
    if (current.id !== workspaceId)
      throw new Error(
        "Cannot switch workspace within a workspace transaction.",
      );
    return fn(current.db);
  }
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE rigour_app`);
    await tx.execute(
      sql`SELECT set_config('app.workspace_id', ${workspaceId}, true)`,
    );
    const context = { id: workspaceId, db: tx, active: true };
    try {
      return await workspace.run(context, () => fn(tx));
    } finally {
      context.active = false;
    }
  });
}

export async function withActiveWorkspaceDb<T>(
  fn: (db: WorkspaceDb) => Promise<T>,
): Promise<T> {
  const current = activeWorkspace();
  if (current) return fn(current.db);
  if (isHostedMode()) {
    const { currentUser } = await import("@/lib/session");
    const user = await currentUser();
    if (user) return withWorkspaceDb(user.workspaceId, fn);
  }
  if ((process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") !== "self_hosted")
    throw new Error("A workspace database context is required in hosted mode.");
  return withWorkspaceDb(await getDefaultWorkspaceId(), fn);
}
