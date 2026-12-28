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
      canEdit
      user={{ id: "user-1", name: "Field Lead", email: "lead@example.com" }}
      initialTheme={theme}
    />,
  );
}

it("shows complete account details inside the menu even for long identities", () => {
  const name = "Alexandra Montgomery-Wellington Field Lead";
  const email = "alexandra.montgomery-wellington@example.com";
  const markup = renderToStaticMarkup(
    <WorkspaceSidebar
      canEdit
      user={{ id: "user-1", name, email }}
      initialTheme="light"
    />,
  );
  const menu = markup.slice(markup.indexOf('popover="auto"'));
  expect(menu).toContain(`>${name}</p>`);
  expect(menu).toContain(`>${email}</p>`);
  expect(menu).not.toContain("truncate");
});

it("places the sole sign-out button inside a popover named by the account holder's name and email", () => {
  const markup = render();
  const target = markup.match(
    /aria-label="Account menu for Field Lead, lead@example\.com" popoverTarget="([^"]+)"/i,
  )?.[1];
  expect(target).toBeDefined();
  const start = markup.indexOf(`id="${target}" popover="auto"`);
  expect(start).toBeGreaterThan(-1);
  const trigger = markup.match(
    /<button[^>]+aria-label="Account menu for[^>]+>.*?<\/button>/,
  )?.[0];
  expect(trigger).toContain(">Field Lead</span>");
  expect(trigger).toContain(">lead@example.com</span>");
  expect(trigger).not.toContain("data-tooltip");
  expect(markup.slice(0, start)).not.toContain("Sign Out");
  expect(markup.slice(start)).toContain("Sign Out</button>");
});

it.each([
  ["light", "Night Stone"],
  ["dark", "Mist Parchment"],
] as const)("offers the other theme from the %s theme", (theme, next) => {
  const markup = render(theme);
  const menuStart = markup.indexOf('popover="auto"');
  expect(menuStart).toBeGreaterThan(-1);
  expect(markup.slice(0, menuStart)).not.toContain(`Switch to ${next}`);
  expect(markup.slice(menuStart)).not.toContain("data-tooltip");
  expect(markup).toContain(`Switch to ${next}</button>`);
});

it.each(["/accounts", "/use-cases"])(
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

it("uses decorative pixel icons for each workspace navigation link", () => {
  const nav = render().match(/<nav[^>]+>.*?<\/nav>/)?.[0];
  const links = nav?.match(/<a\b.*?<\/a>/g) ?? [];
  expect(links).toHaveLength(9);
  expect(nav).toContain('href="/settings/team"');
  for (const link of links) {
    expect(link).toMatch(/<svg[^>]+shape-rendering="crispEdges"/);
    expect(link).toMatch(/<svg[^>]+aria-hidden="true"/);
  }
});

it("keeps Search as the only trigger above the navigation", () => {
  const markup = render();
  expect(markup).toContain("Search");
  expect(markup).not.toContain("Ask agent");
});
