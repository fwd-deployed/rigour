import { expect, test } from "@playwright/test";
import { signIn, user } from "./auth";

test("keep the chosen theme and start a follow-up from the command center", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const html = page.locator("html");
  await expect(html).not.toHaveClass(/dark/);
  const account = page.getByRole("button", { name: /^Account menu/ });
  const menu = page.getByRole("region", { name: "Account actions" });
  await expect(account.getByText(user.name, { exact: true })).toBeVisible();
  await expect(account.getByText(user.email, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Switch to Night Stone" }),
  ).toHaveCount(0);
  await account.click();
  await expect(menu.getByRole("button", { name: "Sign Out" })).toBeVisible();
  await menu.getByRole("button", { name: "Switch to Night Stone" }).click();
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

  await account.click();
  await menu.getByRole("button", { name: "Switch to Mist Parchment" }).click();
  await expect(html).not.toHaveClass(/dark/);
});
