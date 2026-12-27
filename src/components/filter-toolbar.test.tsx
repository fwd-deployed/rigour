import { GitBranch } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { toSearchParams } from "@/lib/filter-query";
import { FilterToolbar } from "./filter-toolbar";

function render(searchParams: Parameters<typeof toSearchParams>[0]) {
  const query = toSearchParams(searchParams);
  return renderToStaticMarkup(
    <FilterToolbar
      path="/deployments"
      query={query}
      search={{
        label: "Search deployments",
        placeholder: "Title or account",
        value: query.get("q") || undefined,
      }}
      facets={[
        {
          name: "stage",
          label: "Stage",
          icon: GitBranch,
          value: query.get("stage") || undefined,
          options: [{ value: "Live", label: "Live" }],
        },
      ]}
    />,
  );
}

describe("FilterToolbar", () => {
  it("removes filters individually or clears them without dropping other query parameters", () => {
    const markup = render({
      view: "list",
      source: ["weekly", "field"],
      stage: "Live",
      q: "Field & Ops",
    });

    expect(markup).toContain('name="view" value="list"');
    expect(markup).toContain('name="source" value="weekly"');
    expect(markup).toContain('name="source" value="field"');
    expect(markup).toContain('name="stage" value="Live"');
    expect(markup).toContain("Edit filter: Stage: Live");
    expect(markup).toContain(
      'href="/deployments?view=list&amp;source=weekly&amp;source=field&amp;stage=Live"',
    );
    expect(markup).toContain(
      'href="/deployments?view=list&amp;source=weekly&amp;source=field&amp;q=Field+%26+Ops"',
    );
    expect(markup).toContain(
      'href="/deployments?view=list&amp;source=weekly&amp;source=field"',
    );
    expect(markup).toContain("Remove filter: Stage: Live");
    expect(markup).toContain("Clear all");
  });

  it("offers Stage in the filter popover but shows no unfiltered chips or select boxes", () => {
    const markup = render({ view: "list", stage: "", q: "" });
    expect(markup).toContain('popover="auto"');
    expect(markup).toContain("Stage");
    expect(markup).not.toContain("<select");
    expect(markup).not.toContain("Active filters");
    expect(markup).not.toContain("Clear all");
  });

  it("keeps a selected value removable when its option is unavailable", () => {
    const markup = render({ stage: "Retired" });
    expect(markup).toContain('name="stage" value="Retired"');
    expect(markup).toContain('aria-label="Remove filter: Stage: Unavailable"');
    expect(markup).toContain('href="/deployments"');
  });

  it("supports a facet-only toolbar and preserves the tab and unrelated parameters", () => {
    const markup = renderToStaticMarkup(
      <FilterToolbar
        path="/accounts/a"
        query={toSearchParams({ tab: "asks", q: "external", status: "Open" })}
        triggerLabel="Apply filters"
        facets={[
          {
            name: "status",
            label: "Status",
            icon: GitBranch,
            value: "Open",
            options: [{ label: "Open", value: "Open" }],
          },
        ]}
      />,
    );
    expect(markup).toContain('aria-label="Apply filters"');
    expect(markup).not.toContain("<form");
    expect(markup).toContain("Edit filter: Status: Open");
    expect(markup).toMatch(
      /aria-label="Clear all"[^>]*href="\/accounts\/a\?tab=asks&amp;q=external"/,
    );
  });
});
