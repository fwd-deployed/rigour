import { and, asc, eq, gt, isNull, lte } from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import { accounts, calendarEvents, useCases } from "@/db/schema";

// People join a few minutes early.
const leadMs = 5 * 60 * 1000;

/** Account-matched calls in progress or about to start, best match first. */
export async function activeCalls(email: string, now = new Date()) {
  return withActiveWorkspaceDb(async (db) => {
    const rows = await db
      .select({
        id: calendarEvents.id,
        title: calendarEvents.title,
        startsAt: calendarEvents.startsAt,
        endsAt: calendarEvents.endsAt,
        attendees: calendarEvents.attendeeEmails,
        account: { id: accounts.id, name: accounts.name },
        useCase: {
          id: useCases.id,
          title: useCases.title,
          stage: useCases.stage,
        },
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
        and(
          isNull(accounts.archivedAt),
          lte(calendarEvents.startsAt, new Date(+now + leadMs)),
          gt(calendarEvents.endsAt, now),
        ),
      )
      .orderBy(asc(calendarEvents.id));
    const started = (call: { startsAt: Date }) => Number(call.startsAt <= now);
    return rows
      .map(({ attendees, ...call }) => ({
        ...call,
        attending: attendees.includes(email.toLowerCase()),
      }))
      .sort(
        (a, b) =>
          Number(b.attending) - Number(a.attending) ||
          started(b) - started(a) ||
          +b.startsAt - +a.startsAt,
      );
  });
}
