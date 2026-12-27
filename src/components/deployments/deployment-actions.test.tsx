import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DeploymentActions } from "./deployment-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it("disables deployment creation until an account exists", () => {
  const empty = renderToStaticMarkup(<DeploymentActions accounts={[]} />);
  expect(empty).toMatch(/<button[^>]+disabled="">New deployment<\/button>/);
  expect(empty).toContain("Create an account before adding a deployment.");
  const ready = renderToStaticMarkup(
    <DeploymentActions accounts={[{ id: "account", name: "Account" }]} />,
  );
  expect(ready).not.toContain('disabled=""');
  expect(ready).not.toContain("Create an account before adding a deployment.");
});
