import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceTopbar } from "./workspace-topbar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/accounts/record",
}));

it("names the current section on a detail route", () => {
  expect(renderToStaticMarkup(<WorkspaceTopbar />)).toContain(
    ">Accounts</span>",
  );
});
