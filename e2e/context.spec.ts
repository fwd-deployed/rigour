import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("index a Markdown source and topology, then search them", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Accounts" }).first().click();
  await page.getByRole("link", { name: "Northstar Health" }).first().click();
  await page.getByRole("link", { name: "Context" }).click();

  const url = "https://docs.northstar.example/runbook.md";
  await page.getByRole("textbox", { name: "Source URL" }).fill(url);
  await page.getByRole("button", { name: "Add source" }).click();
  await expect(
    page.getByRole("button", { name: `Remove ${url}` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Index now" }).click();
  await expect(page.getByText(/^Indexed \d+ documents\.$/)).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search context" });
  const results = page.getByRole("list", { name: "Search results" });
  await search.fill("safety regression");
  await search.press("Enter");
  await expect(results.getByRole("link", { name: url })).toBeVisible();
  await search.fill("PrivateLink");
  await search.press("Enter");
  await expect(results.getByText("Deployment topology").first()).toBeVisible();
});
