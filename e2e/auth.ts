import { expect, type Page } from "@playwright/test";

export const user = {
  name: "E2E Workspace Owner",
  email: "workspace-owner@example.test",
  password: "Local-Playwright-Fixture-Only",
};

export async function fillCredentials(page: Page) {
  await page.getByLabel("Work email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
}

export async function signIn(page: Page) {
  await page.goto("/login");
  await fillCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Command Center" }),
  ).toBeVisible();
}
