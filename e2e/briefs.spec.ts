import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("opens a pre-call brief and the Monday triage", async ({ page }) => {
  await signIn(page);
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Sync calendar" }).click();
  await expect(page.getByText(/^Synced \d+ events/)).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Pre-call brief" }).first().click();
  await expect(
    page.getByRole("heading", { name: /^Pre-call brief:/ }),
  ).toBeVisible();
  for (const name of [
    "Attendees",
    "Use case",
    "Deployment topology",
    "Open blockers",
    "Recent Slack context",
    "Suggested agenda",
  ])
    await expect(page.getByRole("region", { name })).toBeVisible();

  // The signed-in test user has no mock Slack member.
  await page.getByRole("button", { name: "Send to my Slack DM" }).click();
  await expect(
    page.getByText("No connected Slack workspace has a member"),
  ).toBeVisible();

  await page.goto("/briefs");
  await expect(
    page.getByRole("heading", { name: /^Monday triage/ }),
  ).toBeVisible();
});
