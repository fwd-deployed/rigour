import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("sync the mock calendar into Upcoming Calls", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(page).toHaveURL(/\/settings\/integrations$/);
  await page.getByRole("button", { name: "Sync calendar" }).click();
  await expect(
    page.getByText("Synced 3 events; 2 matched an account."),
  ).toBeVisible();
  await expect(page.getByText("Sync status: Succeeded")).toBeVisible();

  await page.getByRole("link", { name: "Command Center" }).first().click();
  const calls = page.getByRole("region", { name: "Upcoming Calls" });
  await expect(calls.getByText("Northstar eval review")).toBeVisible();
  await expect(calls.getByText("With Priya Rao")).toBeVisible();
  await expect(
    calls.getByRole("link", { name: "Northstar Health" }),
  ).toBeVisible();

  // The desktop app's lookup: nothing in the mock feed is in progress.
  const active = await page.request.get("/api/calendar/active");
  expect(await active.json()).toEqual({ calls: [] });
});
