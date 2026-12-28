import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceTopbar } from "./workspace-topbar";

const { usePathname } = vi.hoisted(() => ({
  usePathname: vi.fn(() => "/accounts/record"),
}));

vi.mock("next/navigation", () => ({ usePathname }));

it("names the current section on a detail route", () => {
  expect(
    renderToStaticMarkup(<WorkspaceTopbar canEdit settingsItems={[]} />),
  ).toContain(">Accounts</span>");
});

it("offers the Context Agent from the header", () => {
  expect(
    renderToStaticMarkup(<WorkspaceTopbar canEdit settingsItems={[]} />),
  ).toMatch(/^<header[^>]*>.*aria-label="Ask agent Ctrl\+J".*<\/header>$/);
});

it("names a settings page that an extension added", () => {
  usePathname.mockReturnValueOnce("/settings/billing");
  expect(
    renderToStaticMarkup(
      <WorkspaceTopbar
        canEdit
        settingsItems={[{ label: "Billing", href: "/settings/billing" }]}
      />,
    ),
  ).toContain(">Billing</span>");
});
