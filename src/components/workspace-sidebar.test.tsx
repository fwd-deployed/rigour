import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceSidebar } from "./workspace-sidebar";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn(() => "/") }));

vi.mock("next/navigation", () => ({
  usePathname,
  useRouter: () => ({}),
}));

function render() {
  return renderToStaticMarkup(<WorkspaceSidebar />);
}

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
