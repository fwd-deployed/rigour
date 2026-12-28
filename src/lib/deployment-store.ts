import {
  and,
  asc,
  eq,
  exists,
  getTableColumns,
  ilike,
  isNull,
  or,
} from "drizzle-orm";
import { withActiveWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  contextChunks,
  deployments,
  useCases,
  type NewDeployment,
} from "@/db/schema";
import { deploymentFacetKeys } from "./deployment-topology";
import type {
  DeploymentFields,
  DeploymentFilters,
} from "./deployment-validation";
import { searchPattern } from "./search-store";

function joinedDeployments(db: WorkspaceDb) {
  return db
    .select({
      ...getTableColumns(deployments),
      account: { id: accounts.id, name: accounts.name },
    })
    .from(deployments)
    .innerJoin(accounts, eq(accounts.id, deployments.accountId));
}

export function listDeployments(filters: DeploymentFilters = {}) {
  return withActiveWorkspaceDb(async (db) => {
    const query = filters.q ? searchPattern(filters.q) : undefined;
    return joinedDeployments(db)
      .where(
        and(
          isNull(accounts.archivedAt),
          filters.accountId
            ? eq(deployments.accountId, filters.accountId)
            : undefined,
          ...deploymentFacetKeys.map((key) => {
            const value = filters[key];
            return value ? eq(deployments[key], value) : undefined;
          }),
          query
            ? or(ilike(deployments.name, query), ilike(accounts.name, query))
            : undefined,
        ),
      )
      .orderBy(asc(deployments.name), asc(deployments.id));
  });
}

export type DeploymentDetails = Awaited<
  ReturnType<typeof listDeployments>
>[number];

export function listDeploymentOptions() {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select({
        id: deployments.id,
        name: deployments.name,
        accountId: deployments.accountId,
      })
      .from(deployments)
      .innerJoin(accounts, eq(accounts.id, deployments.accountId))
      .where(isNull(accounts.archivedAt))
      .orderBy(asc(deployments.name), asc(deployments.id));
  });
}

export async function getDeployment(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await joinedDeployments(db)
      .where(and(eq(deployments.id, id), isNull(accounts.archivedAt)))
      .limit(1);
    return record;
  });
}

export function listDeploymentUseCases(id: string, accountId: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select({ id: useCases.id, title: useCases.title, stage: useCases.stage })
      .from(useCases)
      .where(
        and(eq(useCases.deploymentId, id), eq(useCases.accountId, accountId)),
      )
      .orderBy(asc(useCases.title), asc(useCases.id));
  });
}

export class InvalidDeploymentAccount extends Error {}

export async function createDeployment(
  fields: Omit<NewDeployment, "workspaceId">,
) {
  return withActiveWorkspaceDb(async (db) => {
    const id = await db.transaction(async (tx) => {
      const [account] = await tx
        .select({ workspaceId: accounts.workspaceId })
        .from(accounts)
        .where(
          and(eq(accounts.id, fields.accountId), isNull(accounts.archivedAt)),
        )
        .for("share");
      if (!account) throw new InvalidDeploymentAccount();
      const [record] = await tx
        .insert(deployments)
        .values({ ...fields, workspaceId: account.workspaceId })
        .returning({ id: deployments.id });
      return record.id;
    });
    return getDeployment(id);
  });
}

export async function updateDeployment(
  id: string,
  fields: Partial<Omit<DeploymentFields, "accountId">>,
) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .update(deployments)
      .set({ ...fields, updatedAt: new Date() })
      .from(accounts)
      .where(
        and(
          eq(deployments.id, id),
          eq(accounts.id, deployments.accountId),
          isNull(accounts.archivedAt),
        ),
      )
      .returning({ id: deployments.id });
    return record ? getDeployment(id) : undefined;
  });
}

export async function deleteDeployment(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .delete(deployments)
      .where(
        and(
          eq(deployments.id, id),
          exists(
            db
              .select({ id: accounts.id })
              .from(accounts)
              .where(
                and(
                  eq(accounts.id, deployments.accountId),
                  isNull(accounts.archivedAt),
                ),
              ),
          ),
        ),
      )
      .returning({ id: deployments.id });
    if (record)
      await db
        .delete(contextChunks)
        .where(
          and(
            eq(contextChunks.source, "deployment"),
            eq(contextChunks.sourceId, record.id),
          ),
        );
    return Boolean(record);
  });
}
