import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listFeedback } from "@/lib/feedback";
import Feedback from "./page";

vi.mock("@/lib/session", () => ({ currentUser: async () => ({ id: "user" }) }));
vi.mock("@/lib/feedback", { spy: true });

const item: Awaited<ReturnType<typeof listFeedback>>[number] = {
  id: "ask-1",
  title: "Add usage alerts",
  description: null,
  kind: "Product Feedback",
  priority: "P1",
  status: "Open",
  waitingOn: "Core Product",
  externalUrl: "https://github.com/example/project/issues/3",
  tags: ["alerts"],
  createdAt: new Date(0),
  updatedAt: new Date(0),
  account: { id: "account-1", name: "Northstar", tier: "Startup" },
  deployment: null,
  ownerName: "Field Lead",
};

async function render(searchParams: Record<string, string> = {}) {
  return renderToStaticMarkup(
    await Feedback({ searchParams: Promise.resolve(searchParams) }),
  );
}

describe("Product Feedback", () => {
  beforeEach(() => vi.mocked(listFeedback).mockReset());

  it("keeps the filter trigger accessible and places the exception below the row title", async () => {
    vi.mocked(listFeedback).mockResolvedValue([item]);
    const markup = await render();
    expect(markup).toContain('aria-label="Apply filters"');
    expect(markup).toMatch(
      /Add usage alerts<\/a><\/h3><div[^>]*><span[^>]*>P1<\/span>/,
    );
    expect(markup).not.toContain(">Product Feedback</span>");
    expect(markup).toContain('href="/accounts/account-1?tab=asks#ask-ask-1"');
    expect(markup).toContain(item.externalUrl);
  });

  it("distinguishes an empty list from a filter with no results", async () => {
    vi.mocked(listFeedback).mockResolvedValue([]);
    expect(await render()).toContain("No product feedback yet.");
    expect(await render({ status: "Blocked", source: "weekly" })).toContain(
      "No feedback matches these filters.",
    );
  });

  it("renders each theme as a separate chip without a hashtag", async () => {
    vi.mocked(listFeedback).mockResolvedValue([
      { ...item, tags: ["alerts", "operations", "reporting"] },
    ]);
    const markup = await render();
    expect(markup).toMatch(
      /<span class="[^"]*gap-1\.5"><span class="[^"]*rounded-md[^"]*">alerts<\/span><span class="[^"]*rounded-md[^"]*">operations<\/span><span class="[^"]*rounded-md[^"]*">reporting<\/span><\/span>/,
    );
  });
});
