import { expect, test } from "@playwright/test";
import { fillCredentials, user } from "./auth";

test("bootstrap the first workspace user and close public signup", async ({
  page,
}) => {
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(user.name);
  await fillCredentials(page);
  await page.getByRole("button", { name: "Create workspace account" }).click();
  await expect(
    page.getByRole("heading", { name: "Command Center" }),
  ).toBeVisible();

  await page.context().clearCookies();
  await page.goto("/signup");
  await expect(
    page.getByText(
      "Signup is closed or the workspace database is unavailable.",
    ),
  ).toBeVisible();
});
