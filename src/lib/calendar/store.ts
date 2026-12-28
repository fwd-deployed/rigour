import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { withWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  calendarEvents,
  contacts,
  integrationConnections,
  useCases,
  users,
  workspaceMembers,
} from "@/db/schema";
import { getValidAccessToken } from "../token-refresh";
import { calendarConnectionScope, calendarSyncTarget } from "./connections";
import { createGoogleCalendarAdapter } from "./index";
import { matchAccount, matchUseCase } from "./match";
import { mockCalendar } from "./mock";

export const calendarWindowDays = 14;

function calendarScope(workspaceId: string, connectionId: string | null) {
  return and(
    eq(calendarEvents.workspaceId, workspaceId),
    connectionId === null
      ? isNull(calendarEvents.connectionId)
      : eq(calendarEvents.connectionId, connectionId),
  );
}

export function countCalendarEvents(
  workspaceId: string,
  connectionId: string | null,
) {
  return withWorkspaceDb(workspaceId, (db) =>
    db.$count(calendarEvents, calendarScope(workspaceId, connectionId)),
  );
}

function lockCalendar(
  db: WorkspaceDb,
  workspaceId: string,
  connectionId: string | null,
) {
  const key = `calendar-events:${workspaceId}:${connectionId ?? "mock"}`;
  return db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
}

export async function clearCalendarEvents(
  workspaceId: string,
  connectionId: string | null,
) {
  return withWorkspaceDb(workspaceId, async (db) => {
    await lockCalendar(db, workspaceId, connectionId);
    await db
      .delete(calendarEvents)
      .where(calendarScope(workspaceId, connectionId));
  });
}

async function adapter(workspaceId: string, connectionId: string | null) {
  if (connectionId === null) return createGoogleCalendarAdapter(mockCalendar);
  if (process.env.RIGOUR_USE_MOCKS === "true")
    throw new Error("Live Calendar sync is disabled in mock mode.");
  const [connection] = await withWorkspaceDb(workspaceId, (db) =>
    db
      .select({ externalAccountId: integrationConnections.externalAccountId })
      .from(integrationConnections)
      .where(
        and(
          calendarConnectionScope(workspaceId),
          eq(integrationConnections.id, connectionId),
        ),
      ),
  );
  if (!connection) throw new Error("Google Calendar connection not found.");
  const [, calendarId] = JSON.parse(connection.externalAccountId) as [
    string,
    string,
  ];
  const token = await getValidAccessToken(workspaceId, connectionId);
  if (!token) throw new Error("Google Calendar connection not found.");
  return createGoogleCalendarAdapter(() => ({ fetch, token }), calendarId);
}

export async function syncCalendar(
  workspaceId: string,
  connectionId: string | null,
  now = new Date(),
) {
  const calendar = await adapter(workspaceId, connectionId);
  return withWorkspaceDb(workspaceId, async (tx) => {
    await lockCalendar(tx, workspaceId, connectionId);
    if (connectionId === null) {
      if ((await calendarSyncTarget(tx)) !== null)
        throw new Error("Mock Calendar is not the active sync target.");
    } else {
      const [connection] = await tx
        .select({ id: integrationConnections.id })
        .from(integrationConnections)
        .where(
          and(
            calendarConnectionScope(workspaceId),
            eq(integrationConnections.id, connectionId),
          ),
        )
        .for("key share");
      if (!connection) throw new Error("Google Calendar connection not found.");
    }
    const events = await calendar.listEvents(
      now,
      new Date(+now + calendarWindowDays * 24 * 60 * 60 * 1000),
    );
    const team = new Set(
      (
        await tx
          .select({ email: users.email })
          .from(users)
          .innerJoin(workspaceMembers, eq(workspaceMembers.userId, users.id))
          .where(eq(workspaceMembers.workspaceId, workspaceId))
      ).map(({ email }) => email.toLowerCase()),
    );
    const activeAccounts = await tx
      .select({ id: accounts.id, domain: accounts.domain })
      .from(accounts)
      .where(
        and(eq(accounts.workspaceId, workspaceId), isNull(accounts.archivedAt)),
      )
      .for("share");
    const people = await tx
      .select({ accountId: contacts.accountId, email: contacts.email })
      .from(contacts)
      .where(eq(contacts.workspaceId, workspaceId));
    const projects = await tx
      .select({
        id: useCases.id,
        accountId: useCases.accountId,
        stage: useCases.stage,
        ownerEmail: users.email,
      })
      .from(useCases)
      .innerJoin(users, eq(useCases.fdeOwnerId, users.id))
      .where(eq(useCases.workspaceId, workspaceId));
    const matched = events.flatMap((event) => {
      const accountId = matchAccount(
        event.attendeeEmails.filter((email) => !team.has(email)),
        activeAccounts,
        people,
      );
      return accountId
        ? {
            ...event,
            accountId,
            useCaseId: matchUseCase(accountId, event.attendeeEmails, projects),
          }
        : [];
    });
    // Rows of events that remain keep their IDs, which brief links use.
    await tx.delete(calendarEvents).where(
      and(
        calendarScope(workspaceId, connectionId),
        notInArray(
          calendarEvents.externalId,
          matched.map(({ externalId }) => externalId),
        ),
      ),
    );
    for (const event of matched)
      await tx
        .insert(calendarEvents)
        .values({ ...event, workspaceId, connectionId })
        .onConflictDoUpdate({
          target: [
            calendarEvents.workspaceId,
            calendarEvents.connectionId,
            calendarEvents.externalId,
          ],
          set: { ...event, useCaseId: event.useCaseId ?? null },
        });
    return { events: events.length, matched: matched.length };
  });
}
