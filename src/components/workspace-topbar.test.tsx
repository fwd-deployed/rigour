import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceTopbar } from "./workspace-topbar";
import type { Theme } from "@/lib/theme";

vi.mock("next/navigation", () => ({
  usePathname: () => "/accounts/record",
  useRouter: () => ({}),
}));

function render(initialTheme: Theme = "light") {
  return renderToStaticMarkup(
    <WorkspaceTopbar
      user={{ id: "user-1", name: "Field Lead", email: "lead@example.com" }}
      initialTheme={initialTheme}
    />,
  );
}

it("places the sole sign-out button inside a popover named by the account holder's name and email", () => {
  const markup = render();
  const target = markup.match(
    /aria-label="Account menu for Field Lead, lead@example\.com" popoverTarget="([^"]+)"/i,
  )?.[1];
  expect(target).toBeDefined();
  const start = markup.indexOf(`id="${target}" popover="auto"`);
  expect(start).toBeGreaterThan(-1);
  expect(markup.slice(0, start)).not.toContain("Sign out");
  expect(markup.slice(start)).toContain("Sign out</button>");
});

it.each([
  ["light", "Mist Parchment", "Night Stone"],
  ["dark", "Night Stone", "Mist Parchment"],
] as const)("labels the %s theme toggle", (theme, current, next) => {
  const markup = render(theme);
  expect(markup).toContain(`aria-label="Switch to ${next}"`);
  expect(markup).toContain(`>${current}</span>`);
});

it("names the current section on a detail route", () => {
  expect(render()).toContain(">Accounts</span>");
});
