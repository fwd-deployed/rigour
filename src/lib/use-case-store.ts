import {
  and,
  asc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNull,
  ne,
  or,
} from "drizzle-orm";
import { withActiveWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  activities,
  asks,
  contextChunks,
  deployments,
  useCases,
  users,
} from "@/db/schema";
import type { UseCaseFields, UseCaseFilters } from "./use-cases";

const selection = {
  ...getTableColumns(useCases),
  account: { id: accounts.id, name: accounts.name, health: accounts.health },
  fdeOwner: { id: users.id, name: users.name },
  deployment: { id: deployments.id, name: deployments.name },
};

function joinedUseCases(db: WorkspaceDb) {
  return db
    .select(selection)
    .from(useCases)
    .innerJoin(accounts, eq(useCases.accountId, accounts.id))
    .innerJoin(users, eq(useCases.fdeOwnerId, users.id))
    .leftJoin(
      deployments,
      and(
        eq(useCases.deploymentId, deployments.id),
        eq(useCases.accountId, deployments.accountId),
      ),
    );
}

export function listUseCases(filters: UseCaseFilters) {
  return withActiveWorkspaceDb(async (db) => {
    const search = filters.q
      ? `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`
      : undefined;
    return joinedUseCases(db)
      .where(
        and(
          isNull(accounts.archivedAt),
          filters.stage ? eq(useCases.stage, filters.stage) : undefined,
          filters.accountId
            ? eq(useCases.accountId, filters.accountId)
            : undefined,
          filters.owner ? eq(useCases.fdeOwnerId, filters.owner) : undefined,
          search
            ? or(ilike(useCases.title, search), ilike(accounts.name, search))
            : undefined,
        ),
      )
      .orderBy(asc(useCases.title), asc(useCases.id));
  });
}

export type UseCaseDetails = Awaited<ReturnType<typeof listUseCases>>[number];

export async function getUseCase(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await joinedUseCases(db)
      .where(and(eq(useCases.id, id), isNull(accounts.archivedAt)))
      .limit(1);
    return record;
  });
}

export function listUseCaseAccounts() {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(isNull(accounts.archivedAt))
      .orderBy(asc(accounts.name), asc(accounts.id));
  });
}

export class InvalidUseCaseAccount extends Error {}
export class InvalidUseCaseDeployment extends Error {}

type WriteSession = Pick<WorkspaceDb, "select">;

function activeAccounts(db: WriteSession) {
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(isNull(accounts.archivedAt));
}

async function checkAccount(db: WriteSession, id: string) {
  const [account] = await db
    .select({ workspaceId: accounts.workspaceId })
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.archivedAt)))
    .for("share");
  if (!account) throw new InvalidUseCaseAccount();
  return account.workspaceId;
}

async function checkDeployment(
  db: WriteSession,
  accountId: string,
  deploymentId?: string | null,
) {
  if (!deploymentId) return;
  const [deployment] = await db
    .select({ id: deployments.id })
    .from(deployments)
    .where(
      and(
        eq(deployments.id, deploymentId),
        eq(deployments.accountId, accountId),
      ),
    )
    .for("key share");
  if (!deployment) throw new InvalidUseCaseDeployment();
}

export async function createUseCase(fields: UseCaseFields) {
  return withActiveWorkspaceDb(async (db) => {
    const id = await db.transaction(async (tx) => {
      const workspaceId = await checkAccount(tx, fields.accountId);
      await checkDeployment(tx, fields.accountId, fields.deploymentId);
      const [record] = await tx
        .insert(useCases)
        .values({ ...fields, workspaceId })
        .returning({ id: useCases.id });
      return record.id;
    });
    return getUseCase(id);
  });
}

export async function updateUseCase(
  id: string,
  fields: Partial<UseCaseFields>,
) {
  return withActiveWorkspaceDb(async (db) => {
    const record = await db.transaction(async (tx) => {
      const { accountId } = fields;
      if (accountId) await checkAccount(tx, accountId);
      const [current] = await tx
        .select({ accountId: useCases.accountId })
        .from(useCases)
        .where(
          and(
            eq(useCases.id, id),
            inArray(useCases.accountId, activeAccounts(tx)),
          ),
        )
        .for("update");
      if (!current) return;
      await checkDeployment(
        tx,
        accountId ?? current.accountId,
        fields.deploymentId,
      );
      const resetDeployment =
        accountId &&
        accountId.toLowerCase() !== current.accountId &&
        fields.deploymentId === undefined;
      const [updated] = await tx
        .update(useCases)
        .set({
          ...fields,
          ...(resetDeployment ? { deploymentId: null } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(useCases.id, id),
            inArray(useCases.accountId, activeAccounts(tx)),
          ),
        )
        .returning({ id: useCases.id });
      if (updated && accountId) {
        await tx
          .update(asks)
          .set({ accountId })
          .where(and(eq(asks.useCaseId, id), ne(asks.accountId, accountId)));
        await tx
          .update(activities)
          .set({ accountId })
          .where(
            and(
              eq(activities.useCaseId, id),
              ne(activities.accountId, accountId),
            ),
          );
        await tx
          .update(contextChunks)
          .set({ accountId })
          .where(
            and(
              eq(contextChunks.useCaseId, id),
              ne(contextChunks.accountId, accountId),
            ),
          );
      }
      return updated;
    });
    return record ? getUseCase(record.id) : undefined;
  });
}

export async function deleteUseCase(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .delete(useCases)
      .where(
        and(
          eq(useCases.id, id),
          inArray(useCases.accountId, activeAccounts(db)),
        ),
      )
      .returning({ id: useCases.id });
    return Boolean(record);
  });
}
