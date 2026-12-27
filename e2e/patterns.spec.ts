import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("asks shared across accounts are grouped with their ARR", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Patterns", exact: true }).click();
  await page.getByRole("button", { name: "Find patterns" }).click();
  const theme = page.getByRole("region", { name: /audit/i });
  await expect(theme).toContainText("3 accounts · $420,000 ARR");
  await expect(theme).toContainText("Resolved and workarounds");
  await expect(theme).toContainText("a nightly job copies the audit table");
  await theme
    .getByRole("link", { name: "Export dispatch audit history" })
    .click();
  await expect(page).toHaveURL(/tab=asks#ask-/);
});
