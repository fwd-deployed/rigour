import { randomBytes } from "node:crypto";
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
  const clientIp = `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
  await page.route(
    "**/api/auth/login",
    (route) =>
      route.continue({
        headers: { ...route.request().headers(), "x-real-ip": clientIp },
      }),
    { times: 1 },
  );
  await page.goto("/login");
  await fillCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Command Center" }),
  ).toBeVisible();
}
