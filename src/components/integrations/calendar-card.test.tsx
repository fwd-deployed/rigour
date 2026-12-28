import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CalendarCard } from "./calendar-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it.each(["queued", "running"] as const)(
  "lets admins disconnect while a Calendar sync is %s",
  (state) => {
    const markup = renderToStaticMarkup(
      <CalendarCard
        canEdit
        canManage
        connectionId="calendar-connection"
        oauth
        matched={1}
        health={{
          integrationKey: "calendar_sync",
          state,
          attempts: 1,
          lastError: "Calendar credentials expired.",
          updatedAt: new Date(),
          summary: null,
        }}
      />,
    );
    expect(markup).toMatch(/<button[^>]*>Disconnect Google Calendar<\/button>/);
    expect(markup).not.toMatch(
      /<button[^>]*\sdisabled=""[^>]*>Disconnect Google Calendar<\/button>/,
    );
    expect(markup).toMatch(
      /<button[^>]*\sdisabled=""[^>]*>Remove synced events<\/button>/,
    );
  },
);
