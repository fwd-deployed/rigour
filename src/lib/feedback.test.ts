import { describe, expect, it } from "vitest";
import {
  feedbackStats,
  generateFeedbackDigestMarkdown,
  parseFeedbackFilters,
  type FeedbackItem,
} from "./feedback";

const now = new Date("2026-12-26T11:00:00Z");
const item = {
  id: "ask",
  title: "Export [audit] logs",
  description: "Customers need <audit> files.\nAcross workspaces.",
  kind: "Product Feedback",
  priority: "P1",
  status: "Open",
  waitingOn: "Core Product",
  tags: ["audit-export"],
  externalUrl: "https://github.com/example/rigour/issues/10",
  createdAt: now,
  updatedAt: now,
  account: { id: "account", name: "Northstar", tier: "Enterprise" },
  deployment: { id: "deployment", title: "Clinical intake" },
  ownerName: "Maya Chen",
} satisfies FeedbackItem;

describe("Product feedback digest", () => {
  it("formats the filtered asks in the supplied order with safe display text and issue URLs", () => {
    expect(
      generateFeedbackDigestMarkdown(
        [item],
        { status: "Open", linked: "linked" },
        now,
      ),
    ).toBe(
      "# Field-to-Product Feedback\n\n" +
        "Generated: 2026-12-26 · 1 ask\n\n" +
        "Filters: Status: Open · Issue link: Linked to issue\n\n" +
        "- **P1 · Export \\[audit\\] logs** — Northstar (Enterprise)\n" +
        "  - Status: Open · Waiting on: Core Product · FDE owner: Maya Chen\n" +
        "  - Deployment: Clinical intake\n" +
        "  - Themes: audit-export\n" +
        "  - Context: Customers need &lt;audit&gt; files. Across workspaces.\n" +
        "  - [Open issue](<https://github.com/example/rigour/issues/10>)\n",
    );
  });

  it("reports empty results and omits unavailable or unsafe optional fields", () => {
    expect(generateFeedbackDigestMarkdown([], {}, now)).toContain(
      "No feedback matches these filters.",
    );
    const digest = generateFeedbackDigestMarkdown(
      [
        {
          ...item,
          externalUrl: "javascript:alert(1)",
          deployment: null,
          tags: [],
          description: null,
        },
      ],
      {},
      now,
    );
    expect(digest).not.toMatch(
      /javascript:|Open issue|Deployment:|Themes:|Context:/,
    );
  });

  it("preserves inline and reference links in Markdown descriptions", () => {
    const digest = generateFeedbackDigestMarkdown(
      [
        {
          ...item,
          description:
            "See [**audit** docs](https://example.com/help_(audit)?a=1&b=2) or [the issue][tracker].\n\n" +
            "[tracker]: http://example.com/issues/1",
        },
      ],
      {},
      now,
    );
    expect(digest).toContain(
      "Context: See [audit docs](<https://example.com/help_(audit)?a=1&amp;b=2>) or [the issue](<http://example.com/issues/1>).",
    );
  });

  it("leaves unsafe links, image syntax, and link examples in code as inert text", () => {
    const digest = generateFeedbackDigestMarkdown(
      [
        {
          ...item,
          description:
            "[bad](javascript:alert(1)) [relative](/internal) " +
            "![pixel](https://example.com/pixel) `[example](https://example.com)`",
        },
      ],
      {},
      now,
    );
    expect(digest).toContain(
      "Context: \\[bad\\](javascript:alert(1)) \\[relative\\](/internal) " +
        "\\!\\[pixel\\](https://example.com/pixel) \\`\\[example\\](https://example.com)\\`",
    );
  });

  it("counts only actionable feedback and deduplicates affected accounts", () => {
    expect(feedbackStats([])).toEqual({
      open: 0,
      accounts: 0,
      urgent: 0,
      unlinked: 0,
    });
    expect(
      feedbackStats([
        item,
        { ...item, id: "second", externalUrl: null, priority: "P2" },
        { ...item, id: "closed", status: "Done", externalUrl: null },
        { ...item, id: "declined", status: "Won't Do", externalUrl: null },
      ]),
    ).toEqual({ open: 2, accounts: 1, urgent: 1, unlinked: 1 });
  });

  it("accepts supported filters and drops malformed URL values", () => {
    expect(
      parseFeedbackFilters(
        new URLSearchParams({
          status: "Blocked",
          priority: "P2",
          accountId: "7269676F-7572-4000-8000-000000000101",
          linked: "unlinked",
          tag: "audit-export",
        }),
      ),
    ).toEqual({
      status: "Blocked",
      priority: "P2",
      accountId: "7269676f-7572-4000-8000-000000000101",
      linked: "unlinked",
      tag: "audit-export",
    });
    expect(
      Object.values(
        parseFeedbackFilters(
          new URLSearchParams({
            status: "Invalid",
            priority: "P3",
            accountId: "bad",
            linked: "bad",
            tag: "a".repeat(41),
          }),
        ),
      ).every((value) => value === undefined),
    ).toBe(true);
  });
});
