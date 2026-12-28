import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  isNotNull,
  isNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  activities,
  asks,
  calendarEvents,
  contacts,
  useCases,
  users,
} from "@/db/schema";

export type TriageScope = "all" | "mine";
export const triageDayMs = 24 * 60 * 60 * 1000;

export async function getCommandCenter(
  scope: TriageScope,
  currentUserId: string,
  now = new Date(),
) {
  return withActiveWorkspaceDb(async (db) => {
    const activeAccount = isNull(accounts.archivedAt);
    const activeUseCase = notInArray(useCases.stage, ["Handover", "Paused"]);
    const accountOwner =
      scope === "mine" ? eq(accounts.fdeOwnerId, currentUserId) : undefined;
    const useCaseOwner =
      scope === "mine" ? eq(useCases.fdeOwnerId, currentUserId) : undefined;
    const linkedOwner =
      scope === "mine"
        ? sql`coalesce(${useCases.fdeOwnerId}, ${accounts.fdeOwnerId}) = ${currentUserId}`
        : undefined;
    const account = { id: accounts.id, name: accounts.name };
    const useCase = { id: useCases.id, title: useCases.title };
    const [followups, blockers, quietAccounts, goLives, calls] =
      await Promise.all([
        db
          .select({
            id: activities.id,
            summary: activities.summary,
            dueAt: activities.dueAt,
            account,
            useCase,
          })
          .from(activities)
          .innerJoin(accounts, eq(activities.accountId, accounts.id))
          .leftJoin(useCases, eq(activities.useCaseId, useCases.id))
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
            useCase,
          })
          .from(asks)
          .innerJoin(accounts, eq(asks.accountId, accounts.id))
          .leftJoin(useCases, eq(asks.useCaseId, useCases.id))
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
                  .select({ id: useCases.id })
                  .from(useCases)
                  .where(
                    and(eq(useCases.accountId, accounts.id), activeUseCase),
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
            ...useCase,
            stage: useCases.stage,
            targetGoLiveDate: useCases.targetGoLiveDate,
            account,
            owner: users.name,
          })
          .from(useCases)
          .innerJoin(accounts, eq(useCases.accountId, accounts.id))
          .innerJoin(users, eq(useCases.fdeOwnerId, users.id))
          .where(
            and(
              activeAccount,
              activeUseCase,
              notInArray(useCases.stage, ["Live"]),
              isNotNull(useCases.targetGoLiveDate),
              useCaseOwner,
            ),
          )
          .orderBy(asc(useCases.targetGoLiveDate), asc(useCases.id)),
        db
          .select({
            id: calendarEvents.id,
            title: calendarEvents.title,
            startsAt: calendarEvents.startsAt,
            url: calendarEvents.url,
            meetingUrl: calendarEvents.meetingUrl,
            contacts: sql<string[]>`array(
          select ${contacts.name} from ${contacts}
          where ${contacts.accountId} = ${calendarEvents.accountId}
            and lower(${contacts.email}) = any(${calendarEvents.attendeeEmails})
          order by ${contacts.name}
        )`,
            account,
            useCase,
          })
          .from(calendarEvents)
          .innerJoin(accounts, eq(calendarEvents.accountId, accounts.id))
          .leftJoin(
            useCases,
            and(
              eq(calendarEvents.useCaseId, useCases.id),
              eq(useCases.accountId, accounts.id),
            ),
          )
          .where(
            and(activeAccount, gt(calendarEvents.endsAt, now), linkedOwner),
          )
          .orderBy(asc(calendarEvents.startsAt), asc(calendarEvents.id)),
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
      calls,
    };
  });
}

export type CommandCenterData = Awaited<ReturnType<typeof getCommandCenter>>;
