import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Ask } from "@/db/schema";
import type { AskFilters } from "@/lib/asks";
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

function render(asks: Ask[], filters: AskFilters = {}) {
  return renderToStaticMarkup(
    <AsksPanel
      asks={asks}
      accountId={ask.accountId}
      deployments={[]}
      filters={filters}
      toolbar={<button>Filter</button>}
    />,
  );
}

describe("AsksPanel", () => {
  it("places an urgent priority at the start of the metadata, after the heading", () => {
    const markup = render([ask]);
    expect(markup).toMatch(
      /Confirm cutover<\/h3><div[^>]+><span[^>]+>P0<\/span><span>Blocker<\/span>/,
    );
  });

  it("keeps closed ask priority as plain metadata", () => {
    const markup = render([{ ...ask, status: "Done" }]);
    expect(markup).toContain("<span>Blocker</span><span>P0</span>");
  });

  it.each(["Open", "Done"] as const)(
    "places a neutral P2 badge before other metadata on a %s ask",
    (status) => {
      const markup = render([{ ...ask, priority: "P2", status }]);
      expect(markup).toMatch(
        /Confirm cutover<\/h3><div[^>]+><span class="[^"]*border-border text-muted-foreground">P2<\/span><span>Blocker<\/span>/,
      );
    },
  );

  it("shows the empty message when there are no asks", () => {
    expect(render([])).toContain("No asks yet.");
  });

  it("puts the filter and creation actions above the filtered empty state without a repeated heading", () => {
    const markup = render([], { kind: "Blocker" });
    expect(markup).toMatch(
      />Filter<\/button>.*> New ask<\/button>.*No asks match these filters\./,
    );
    expect(markup).not.toMatch(/<h2[^>]*>Asks<\/h2>/);
  });
});
