import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Breadcrumb } from "./breadcrumb";

it("links to the parent and marks the detail page as current", () => {
  const markup = renderToStaticMarkup(
    <Breadcrumb
      parent={{ href: "/accounts", label: "Accounts" }}
      current="Field & Ops"
    />,
  );
  expect(markup).toContain('<nav aria-label="Breadcrumb">');
  expect(markup).toContain('href="/accounts">Accounts</a>');
  expect(markup).toContain('aria-current="page"');
  expect(markup).toContain("Field &amp; Ops");
  expect(markup.match(/<a\s/g)).toHaveLength(1);
});
