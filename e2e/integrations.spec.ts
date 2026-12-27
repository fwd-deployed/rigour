import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("open Slack setup from the sidebar", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(
    page.getByRole("heading", { name: "Integrations" }),
  ).toBeVisible();
  await page.getByLabel("Bot token").fill("not-a-token");
  await page.getByRole("button", { name: "Connect with token" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "xoxb-" })).toHaveText(
    "Enter a Slack bot token (it starts with xoxb-).",
  );
});
