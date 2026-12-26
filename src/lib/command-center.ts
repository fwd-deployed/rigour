import {
  and,
  asc,
  desc,
  eq,
  exists,
  isNotNull,
  isNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, activities, asks, deployments, users } from "@/db/schema";

export type TriageScope = "all" | "mine";
export const triageDayMs = 24 * 60 * 60 * 1000;

export async function getCommandCenter(
  scope: TriageScope,
  currentUserId: string,
  now = new Date(),
) {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");

  const activeAccount = isNull(accounts.archivedAt);
  const activeDeployment = notInArray(deployments.stage, [
    "Handover",
    "Paused",
  ]);
  const accountOwner =
    scope === "mine" ? eq(accounts.fdeOwnerId, currentUserId) : undefined;
  const deploymentOwner =
    scope === "mine" ? eq(deployments.fdeOwnerId, currentUserId) : undefined;
  const linkedOwner =
    scope === "mine"
      ? sql`coalesce(${deployments.fdeOwnerId}, ${accounts.fdeOwnerId}) = ${currentUserId}`
      : undefined;
  const account = { id: accounts.id, name: accounts.name };
  const deployment = { id: deployments.id, title: deployments.title };
  const [followups, blockers, quietAccounts, goLives] = await Promise.all([
    db
      .select({
        id: activities.id,
        summary: activities.summary,
        dueAt: activities.dueAt,
        account,
        deployment,
      })
      .from(activities)
      .innerJoin(accounts, eq(activities.accountId, accounts.id))
      .leftJoin(deployments, eq(activities.deploymentId, deployments.id))
      .where(
        and(
          activeAccount,
          eq(activities.kind, "Follow-up"),
          isNull(activities.completedAt),
          linkedOwner,
        ),
      )
      .orderBy(
        sql`${activities.dueAt} asc nulls last`,
        desc(activities.occurredAt),
        asc(activities.id),
      ),
    db
      .select({
        id: asks.id,
        title: asks.title,
        priority: asks.priority,
        waitingOn: asks.waitingOn,
        externalUrl: asks.externalUrl,
        account,
        deployment,
      })
      .from(asks)
      .innerJoin(accounts, eq(asks.accountId, accounts.id))
      .leftJoin(deployments, eq(asks.deploymentId, deployments.id))
      .where(
        and(
          activeAccount,
          or(eq(asks.kind, "Blocker"), eq(asks.status, "Blocked")),
          notInArray(asks.status, ["Done", "Won't Do"]),
          linkedOwner,
        ),
      )
      .orderBy(asc(asks.priority), desc(asks.updatedAt), asc(asks.id)),
    db
      .select({
        ...account,
        tier: accounts.tier,
        health: accounts.health,
        lastActivityAt: accounts.lastActivityAt,
        owner: users.name,
      })
      .from(accounts)
      .innerJoin(users, eq(accounts.fdeOwnerId, users.id))
      .where(
        and(
          activeAccount,
          accountOwner,
          or(
            isNull(accounts.lastActivityAt),
            lt(accounts.lastActivityAt, new Date(+now - 7 * triageDayMs)),
          ),
          exists(
            db
              .select({ id: deployments.id })
              .from(deployments)
              .where(
                and(eq(deployments.accountId, accounts.id), activeDeployment),
              ),
          ),
        ),
      )
      .orderBy(
        sql`${accounts.lastActivityAt} asc nulls first`,
        asc(accounts.id),
      ),
    db
      .select({
        ...deployment,
        stage: deployments.stage,
        targetGoLiveDate: deployments.targetGoLiveDate,
        account,
        owner: users.name,
      })
      .from(deployments)
      .innerJoin(accounts, eq(deployments.accountId, accounts.id))
      .innerJoin(users, eq(deployments.fdeOwnerId, users.id))
      .where(
        and(
          activeAccount,
          activeDeployment,
          notInArray(deployments.stage, ["Live"]),
          isNotNull(deployments.targetGoLiveDate),
          deploymentOwner,
        ),
      )
      .orderBy(asc(deployments.targetGoLiveDate), asc(deployments.id)),
  ]);

  return {
    now,
    followups: followups.map((item) => ({
      ...item,
      overdue: item.dueAt !== null && item.dueAt < now,
    })),
    blockers,
    quietAccounts,
    goLives,
  };
}

export type CommandCenterData = Awaited<ReturnType<typeof getCommandCenter>>;
