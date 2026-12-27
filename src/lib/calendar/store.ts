import { eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  accounts,
  calendarEvents,
  contacts,
  useCases,
  users,
} from "@/db/schema";
import { calendarAdapter } from "./index";
import { matchAccount, matchUseCase } from "./match";

export const calendarWindowDays = 14;

function database() {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

export function countCalendarEvents() {
  return database().$count(calendarEvents);
}

export async function clearCalendarEvents() {
  await database().delete(calendarEvents);
}

export async function syncCalendar(now = new Date()) {
  const events = await calendarAdapter().listEvents(
    now,
    new Date(+now + calendarWindowDays * 24 * 60 * 60 * 1000),
  );
  return database().transaction(async (tx) => {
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
      .where(isNull(accounts.archivedAt))
      .for("share");
    const people = await tx
      .select({ accountId: contacts.accountId, email: contacts.email })
      .from(contacts);
    const projects = await tx
      .select({
        id: useCases.id,
        accountId: useCases.accountId,
        stage: useCases.stage,
        ownerEmail: users.email,
      })
      .from(useCases)
      .innerJoin(users, eq(useCases.fdeOwnerId, users.id));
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
    await tx.delete(calendarEvents);
    if (matched.length) await tx.insert(calendarEvents).values(matched);
    return { events: events.length, matched: matched.length };
  });
}
