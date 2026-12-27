import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("keep the chosen theme and start a follow-up from the command center", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const html = page.locator("html");
  await expect(html).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Switch to Night Stone" }).click();
  await expect(html).toHaveClass(/dark/);
  await page.reload();
  await expect(html).toHaveClass(/dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  await page.getByRole("button", { name: "New follow-up" }).click();
  const dialog = page.getByRole("dialog", { name: "Log Activity" });
  await expect(dialog.getByLabel("Due date")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Account menu/ }).click();
  await page
    .getByRole("region", { name: "Account actions" })
    .getByRole("button", { name: "Switch to Mist Parchment" })
    .click();
  await expect(html).not.toHaveClass(/dark/);
});
