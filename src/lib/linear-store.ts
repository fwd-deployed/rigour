import { and, asc, eq } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { integrationConnections } from "@/db/schema";
import {
  withActiveWorkspaceDb,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";

const isLinear = eq(integrationConnections.provider, "linear");

export async function findLinearWorkspace(organizationId: string) {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  const [connection] = await db
    .select({ workspaceId: integrationConnections.workspaceId })
    .from(integrationConnections)
    .where(
      and(
        isLinear,
        eq(integrationConnections.externalAccountId, organizationId),
      ),
    );
  return connection?.workspaceId;
}

const connectionFields = {
  id: integrationConnections.id,
  organizationId: integrationConnections.externalAccountId,
  workspaceId: integrationConnections.workspaceId,
};

export function listLinearConnections(workspaceId?: string) {
  const select = async (db: WorkspaceDb) =>
    db
      .select(connectionFields)
      .from(integrationConnections)
      .where(isLinear)
      .orderBy(
        asc(integrationConnections.createdAt),
        asc(integrationConnections.id),
      );
  return workspaceId
    ? withWorkspaceDb(workspaceId, select)
    : withActiveWorkspaceDb(select);
}

export async function deleteLinearConnection(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [connection] = await db
      .delete(integrationConnections)
      .where(and(isLinear, eq(integrationConnections.id, id)))
      .returning({ id: integrationConnections.id });
    return Boolean(connection);
  });
}
