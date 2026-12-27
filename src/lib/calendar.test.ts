import { describe, expect, it, vi } from "vitest";
import { createGoogleCalendarAdapter } from "./calendar";
import { matchAccount, matchUseCase } from "./calendar/match";
import { mockFeed } from "./calendar/mock";

const accounts = [
  { id: "a", domain: "acme.example" },
  { id: "b", domain: "beta.example" },
];

describe("Google Calendar adapter", () => {
  const from = new Date("2027-01-01T00:00:00Z");
  const to = new Date("2027-01-15T00:00:00Z");

  it("pages through events.list and keeps only timed, live events", async () => {
    const [first] = mockFeed(from).items;
    const api = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          items: [
            {
              ...first,
              attendees: [
                { email: "Priya@Northstar.example" },
                { email: "room@resource.example", resource: true },
              ],
            },
            { ...first, id: "allday", start: { date: "2027-01-02" } },
            { id: "gone", status: "cancelled" },
          ],
          nextPageToken: "two",
        }),
      )
      .mockResolvedValueOnce(Response.json({ items: [] }));
    const adapter = createGoogleCalendarAdapter(
      () => ({ fetch: api, token: "token" }),
      "team@example.com",
    );

    expect(await adapter.listEvents(from, to)).toMatchObject([
      {
        externalId: "mocknorthstar",
        attendeeEmails: ["priya@northstar.example"],
      },
    ]);
    const url = new URL(String(api.mock.calls[1][0]));
    expect(url.pathname).toBe(
      "/calendar/v3/calendars/team%40example.com/events",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      singleEvents: "true",
      orderBy: "startTime",
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      pageToken: "two",
    });
  });

  it("leaves out attendees who declined", async () => {
    const [first] = mockFeed(from).items;
    const adapter = createGoogleCalendarAdapter(() => ({
      fetch: async () =>
        Response.json({
          items: [
            {
              ...first,
              attendees: [
                { email: "yes@acme.example", responseStatus: "accepted" },
                { email: "no@acme.example", responseStatus: "declined" },
              ],
            },
          ],
        }),
      token: "token",
    }));
    expect(await adapter.listEvents(from, to)).toMatchObject([
      { attendeeEmails: ["yes@acme.example"] },
    ]);
  });

  it("takes the video entry point when there is no Meet link", async () => {
    const [first] = mockFeed(from).items;
    const conferenceData = {
      entryPoints: [
        { entryPointType: "phone", uri: "tel:+1-555-0100" },
        { entryPointType: "video", uri: "https://zoom.example/j/1" },
      ],
    };
    const adapter = createGoogleCalendarAdapter(() => ({
      fetch: async () =>
        Response.json({
          items: [{ ...first, hangoutLink: undefined, conferenceData }],
        }),
      token: "token",
    }));
    expect(await adapter.listEvents(from, to)).toMatchObject([
      { meetingUrl: "https://zoom.example/j/1" },
    ]);
  });

  it("fails on an API error", async () => {
    const adapter = createGoogleCalendarAdapter(() => ({
      fetch: async () => new Response("", { status: 401 }),
      token: "expired",
    }));
    await expect(adapter.listEvents(from, to)).rejects.toThrow("401");
  });
});

describe("calendar matching", () => {
  it("prefers contacts, then the most attendees, by exact domain", () => {
    const contacts = [{ accountId: "b", email: "Bo@gmail.example" }];
    expect(matchAccount(["x@acme.example"], accounts, contacts)).toBe("a");
    expect(
      matchAccount(
        ["x@acme.example", "y@acme.example", "bo@gmail.example"],
        accounts,
        contacts,
      ),
    ).toBe("b");
    expect(
      matchAccount(
        ["x@beta.example", "y@beta.example", "z@acme.example"],
        accounts,
        [],
      ),
    ).toBe("b");
    expect(matchAccount(["x@eu.acme.example"], accounts, [])).toBeNull();
  });

  it("links a use case only when the choice is unambiguous", () => {
    const useCase = (
      id: string,
      stage: string,
      ownerEmail = "o@r.example",
    ) => ({
      id,
      accountId: "a",
      stage,
      ownerEmail,
    });
    const match = (list: ReturnType<typeof useCase>[], emails: string[] = []) =>
      matchUseCase("a", emails, list);
    expect(match([useCase("1", "Live"), useCase("2", "Building")])).toBe("2");
    expect(match([useCase("1", "Live")])).toBe("1");
    const two = [
      useCase("1", "Scoping", "Maya@r.example"),
      useCase("2", "Building"),
    ];
    expect(match(two)).toBeNull();
    expect(match(two, ["maya@r.example"])).toBe("1");
  });
});
