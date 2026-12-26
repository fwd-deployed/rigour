import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Ask } from "@/db/schema";
import { AsksPanel } from "./asks-panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const ask: Ask = {
  id: "ask-1",
  accountId: "account-1",
  deploymentId: null,
  title: "Confirm cutover",
  kind: "Blocker",
  status: "Open",
  waitingOn: "Customer",
  priority: "P0",
  description: null,
  tags: [],
  externalUrl: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function render(asks: Ask[]) {
  return renderToStaticMarkup(
    <AsksPanel
      asks={asks}
      accountId={ask.accountId}
      deployments={[]}
      filters={{}}
      path="/accounts/account-1"
    />,
  );
}

describe("AsksPanel", () => {
  it("places an urgent priority at the start of the metadata, after the heading", () => {
    const markup = render([ask]);
    expect(markup).toMatch(
      /Confirm cutover<\/h3><\/div><div[^>]+><span[^>]+>P0<\/span><span>Blocker<\/span>/,
    );
  });

  it("keeps closed ask priority as plain metadata", () => {
    const markup = render([{ ...ask, status: "Done" }]);
    expect(markup).toContain("<span>Blocker</span><span>P0</span>");
  });

  it("shows the empty message when there are no asks", () => {
    expect(render([])).toContain("No asks yet.");
  });
});
