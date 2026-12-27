import type { Transport } from "../integration-adapter";
import type { GoogleEvent } from "./index";

const hourMs = 60 * 60 * 1000;

/** A `calendar#events` response about the demo accounts, relative to `now`. */
export function mockFeed(now = new Date()) {
  const event = (
    id: string,
    summary: string,
    hours: number,
    emails: string[],
    extra: Partial<GoogleEvent> = {},
  ) => ({
    kind: "calendar#event",
    id,
    status: "confirmed" as const,
    htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    summary,
    start: { dateTime: new Date(+now + hours * hourMs).toISOString() },
    end: { dateTime: new Date(+now + (hours + 1) * hourMs).toISOString() },
    attendees: emails.map((email) => ({
      email,
      responseStatus: "accepted",
    })),
    ...extra,
  });
  return {
    kind: "calendar#events",
    summary: "Mock calendar",
    items: [
      // Opt-in, so that there is a call in progress to bind to.
      ...(process.env.CALENDAR_MOCK_LIVE_CALL === "true"
        ? [
            event(
              "mocklive",
              "Northstar architecture call",
              -0.1,
              ["maya@rigour.example", "priya@northstar.example"],
              { hangoutLink: "https://meet.google.com/liv-ecal-lnw" },
            ),
          ]
        : []),
      event(
        "mocknorthstar",
        "Northstar eval review",
        20,
        ["maya@rigour.example", "priya@northstar.example"],
        { hangoutLink: "https://meet.google.com/abc-defg-hij" },
      ),
      event("mockmeridian", "Meridian dispatch sync", 68, [
        "alex@rigour.example",
        "ops@meridian.example",
      ]),
      event("mockinternal", "Rigour team standup", 24, [
        "maya@rigour.example",
        "alex@rigour.example",
      ]),
      event(
        "mockcanceled",
        "Canceled Kestrel call",
        44,
        ["samira@kestrel.example"],
        { status: "cancelled" },
      ),
    ],
  };
}

export const mockCalendar: Transport = () => ({
  token: "ya29.mock",
  fetch: async () => Response.json(mockFeed()),
});
