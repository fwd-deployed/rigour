import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoLiveDate } from "./deployment-display";

const now = new Date("2026-05-05T23:59:59Z");

describe("GoLiveDate", () => {
  it("emphasizes overdue targets and still shows the calendar date", () => {
    const markup = renderToStaticMarkup(
      <GoLiveDate date="2026-05-04" now={now} stage="Building" />,
    );
    expect(markup).toContain('<time dateTime="2026-05-04">May 4, 2026</time>');
    expect(markup).toContain("text-[11px]");
    expect(markup).toContain("1 day overdue");
    expect(markup.indexOf("1 day overdue")).toBeLessThan(
      markup.indexOf("Building"),
    );
    expect(markup.indexOf("Building")).toBeLessThan(markup.indexOf("<time"));
  });

  it.each([
    ["2026-05-05", "Due today"],
    ["2026-05-17", "In 12 days"],
  ])("renders the %s horizon as plain text", (date, label) => {
    const markup = renderToStaticMarkup(
      <GoLiveDate date={date} now={now} showHorizon />,
    );
    expect(markup).toContain(label);
    expect(markup).not.toContain("text-[11px]");
  });

  it("shows only the empty label when no target is set", () => {
    expect(renderToStaticMarkup(<GoLiveDate date={null} />)).toBe("Not set");
  });
});
