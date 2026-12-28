import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  accounts,
  calendarEvents,
  contacts,
  useCases,
  users,
} from "@/db/schema";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { calendarAdapter } from "./index";
import { matchAccount, matchUseCase } from "./match";

export const calendarWindowDays = 14;

function database() {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

function legacyCalendar(workspaceId: string) {
  return and(
    eq(calendarEvents.workspaceId, workspaceId),
    isNull(calendarEvents.connectionId),
  );
}

export async function countCalendarEvents() {
  const db = database();
  return db.$count(
    calendarEvents,
    legacyCalendar(await getDefaultWorkspaceId(db)),
  );
}

export async function clearCalendarEvents() {
  const db = database();
  await db
    .delete(calendarEvents)
    .where(legacyCalendar(await getDefaultWorkspaceId(db)));
}

export async function syncCalendar(now = new Date()) {
  const events = await calendarAdapter().listEvents(
    now,
    new Date(+now + calendarWindowDays * 24 * 60 * 60 * 1000),
  );
  return database().transaction(async (tx) => {
    const workspaceId = await getDefaultWorkspaceId(tx);
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('calendar_events'))`,
    );
    const team = new Set(
      (await tx.select({ email: users.email }).from(users)).map(({ email }) =>
        email.toLowerCase(),
      ),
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
        legacyCalendar(workspaceId),
        notInArray(
          calendarEvents.externalId,
          matched.map(({ externalId }) => externalId),
        ),
      ),
    );
    for (const event of matched)
      await tx
        .insert(calendarEvents)
        .values({ ...event, workspaceId })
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
