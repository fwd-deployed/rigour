import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceSidebar } from "./workspace-sidebar";
import type { Theme } from "@/lib/theme";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn(() => "/") }));

vi.mock("next/navigation", () => ({
  usePathname,
  useRouter: () => ({}),
}));

function render(theme: Theme = "light") {
  return renderToStaticMarkup(
    <WorkspaceSidebar
      user={{ id: "user-1", name: "Field Lead", email: "lead@example.com" }}
      initialTheme={theme}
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
  ["light", "Night Stone"],
  ["dark", "Mist Parchment"],
] as const)("offers the other theme from the %s theme", (theme, next) => {
  const markup = render(theme);
  expect(markup).toContain(`aria-label="Switch to ${next}"`);
  expect(markup).toContain(`Switch to ${next}</button>`);
});

it.each(["/accounts", "/deployments"])(
  "marks %s as the current section on a detail route",
  (href) => {
    usePathname.mockReturnValue(`${href}/record`);
    const markup = render();
    expect(markup).toMatch(
      new RegExp(`<a aria-current="location"[^>]+href="${href}"`),
    );
  },
);

it("does not match a partial segment", () => {
  usePathname.mockReturnValue("/accounts-archive");
  expect(render()).not.toContain("aria-current=");
});
