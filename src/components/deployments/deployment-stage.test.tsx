import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StageProgress } from "./deployment-stage";

it.each([
  ["Scoping", 1],
  ["Building", 3],
  ["Handover", 5],
] as const)("fills the segments reached at %s", (stage, reached) => {
  const markup = renderToStaticMarkup(<StageProgress stage={stage} />);
  expect(markup.match(/data-reached="true"/g)).toHaveLength(reached);
  expect(markup.match(/data-reached=/g)).toHaveLength(5);
});

it("shows no progress for a paused deployment", () => {
  expect(renderToStaticMarkup(<StageProgress stage="Paused" />)).toBe("");
});
