import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TriageDashboard } from "./triage-dashboard";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it.each([
  ["all", "My Accounts", "users"],
  ["mine", "All Accounts", "user"],
] as const)(
  "shows the active %s scope icon and labels the destination",
  (scope, label, icon) => {
    const markup = renderToStaticMarkup(
      <TriageDashboard
        canEdit
        data={{
          now: new Date("2027-01-01"),
          followups: [],
          blockers: [],
          quietAccounts: [],
          goLives: [],
          calls: [],
        }}
        scope={scope}
      />,
    );
    const scopeNav = markup.match(
      /<nav aria-label="Triage scope">.*?<\/nav>/,
    )?.[0];
    expect(scopeNav).toContain(`data-tooltip="${label}"`);
    expect(scopeNav).toMatch(new RegExp(`lucide-${icon}\\b(?!-)`));
  },
);
