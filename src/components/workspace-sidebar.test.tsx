import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceSidebar } from "./workspace-sidebar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({}),
}));

it("places the sole sign-out button inside the avatar popover", () => {
  const markup = renderToStaticMarkup(
    <WorkspaceSidebar
      user={{ id: "user-1", name: "Field Lead", email: "lead@example.com" }}
    />,
  );
  const target = markup.match(
    /aria-label="Account menu for Field Lead" popoverTarget="([^"]+)"/i,
  )?.[1];
  expect(target).toBeDefined();
  const start = markup.indexOf(`id="${target}" popover="auto"`);
  expect(start).toBeGreaterThan(-1);
  expect(markup.slice(0, start)).not.toContain("Sign out");
  expect(markup.slice(start)).toContain("Sign out</button>");
});
