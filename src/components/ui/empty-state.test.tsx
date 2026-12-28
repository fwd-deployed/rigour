import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CloseoutsPixelIcon } from "@/components/icons";
import { EmptyState } from "./empty-state";
import { ShortcutHint } from "./shortcut-hint";

it("pairs a decorative pixel icon with a title and description", () => {
  const markup = renderToStaticMarkup(
    <EmptyState
      icon={CloseoutsPixelIcon}
      title="Nothing to review"
      description="Every call is wrapped up."
    />,
  );
  expect(markup).toContain('<span aria-hidden="true"');
  expect(markup).toContain('shape-rendering="crispEdges"');
  expect(markup).toContain("Nothing to review");
  expect(markup).toContain("Every call is wrapped up.");
});

it("spaces the Command icon from its letter without adding text", () => {
  expect(renderToStaticMarkup(<ShortcutHint hint="⌘K" />)).toBe(
    '<span class="me-1">⌘</span>K',
  );
  expect(renderToStaticMarkup(<ShortcutHint hint="Ctrl+J" />)).toBe("Ctrl+J");
});
