import {
  type IntegrationAdapter,
  readJson,
  type Transport,
} from "../integration-adapter";
import { mockCalendar } from "./mock";

export type CalendarEvent = {
  externalId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  url: string | null;
  meetingUrl: string | null;
  attendeeEmails: string[];
};

export interface CalendarAdapter extends IntegrationAdapter<"google_calendar"> {
  listEvents(from: Date, to: Date): Promise<CalendarEvent[]>;
}

/** The fields of a Calendar API v3 `Events` resource that Rigour reads. */
export type GoogleEvent = {
  id: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
  };
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: {
    email?: string;
    resource?: boolean;
    responseStatus?: "needsAction" | "declined" | "tentative" | "accepted";
  }[];
};

function toEvent(event: GoogleEvent): CalendarEvent | null {
  // All-day events have `date` instead of `dateTime`.
  const startsAt = new Date(event.start?.dateTime ?? "");
  const endsAt = new Date(event.end?.dateTime ?? "");
  if (event.status === "cancelled" || isNaN(+startsAt) || isNaN(+endsAt))
    return null;
  return {
    externalId: event.id,
    title: event.summary?.trim() || "Untitled event",
    startsAt,
    endsAt,
    url: event.htmlLink ?? null,
    meetingUrl:
      event.hangoutLink ??
      event.conferenceData?.entryPoints?.find(
        (entry) => entry.entryPointType === "video",
      )?.uri ??
      null,
    attendeeEmails: [
      ...new Set(
        (event.attendees ?? []).flatMap(
          ({ email, resource, responseStatus }) =>
            email && !resource && responseStatus !== "declined"
              ? [email.toLowerCase()]
              : [],
        ),
      ),
    ],
  };
}

export function createGoogleCalendarAdapter(
  transport: Transport,
  calendarId = "primary",
): CalendarAdapter {
  return {
    provider: "google_calendar",
    async listEvents(from, to) {
      const events: CalendarEvent[] = [];
      let pageToken: string | undefined;
      do {
        const url = new URL(
          `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
        );
        url.search = new URLSearchParams({
          singleEvents: "true",
          orderBy: "startTime",
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          maxResults: "250",
          ...(pageToken && { pageToken }),
        }).toString();
        const { fetch, token } = transport(url.href);
        const page: { items?: GoogleEvent[]; nextPageToken?: string } =
          await readJson(
            await fetch(url.href, {
              headers: { Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(10_000),
            }),
          );
        events.push(
          ...(page.items ?? []).flatMap((item) => toEvent(item) ?? []),
        );
        pageToken = page.nextPageToken;
      } while (pageToken);
      return events;
    },
  };
}

export function calendarMode() {
  return process.env.CALENDAR_SYNC_MODE === "live" ? "live" : "mock";
}

function liveCalendar(): ReturnType<Transport> {
  const token = process.env.GOOGLE_CALENDAR_ACCESS_TOKEN;
  if (!token) throw new Error("Set GOOGLE_CALENDAR_ACCESS_TOKEN.");
  return { fetch, token };
}

export function calendarAdapter() {
  return createGoogleCalendarAdapter(
    calendarMode() === "live" ? liveCalendar : mockCalendar,
    process.env.GOOGLE_CALENDAR_ID || "primary",
  );
}
