import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("navigate to a search result and create an ask from the command palette", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "Linux x86_64" });
  });
  await signIn(page);
  const trigger = page.getByRole("button", { name: /Search \/ Quick add/ });
  await expect(trigger).toContainText("Ctrl+K");
  await trigger.focus();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Search workspace" });
  await search.fill("Support audit log export");
  const result = page.getByRole("option", { name: /Support audit log export/ });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/\?tab=asks#ask-/);
  await expect(
    page.getByText("Support audit log export", { exact: true }),
  ).toBeVisible();

  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("link", { name: "Command Center" })
    .click();
  await expect(page).toHaveURL("/");
  await page.keyboard.press("Control+k");
  await page.getByRole("option", { name: "New Ask" }).click();
  const dialog = page.getByRole("dialog", { name: "New Ask", exact: true });
  await dialog
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: "Northstar Health" });
  await dialog
    .getByRole("combobox", { name: /Deployment/ })
    .selectOption({ label: "Safety escalation evals" });
  await dialog
    .getByLabel("Title", { exact: true })
    .fill("Confirm the rollout owner");

  await page.route(
    "**/api/asks",
    (route) =>
      route.fulfill({
        status: 500,
        json: { error: "Could not save the ask." },
      }),
    { times: 1 },
  );
  const viewAsk = page.getByRole("link", { name: "View ask", exact: true });
  await expect(viewAsk).toHaveCount(0);
  await dialog.getByRole("button", { name: "Create ask" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Could not save the ask.");
  await expect(viewAsk).toHaveCount(0);
  await dialog.getByRole("button", { name: "Create ask" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("status").filter({ hasText: "Ask created." }),
  ).toBeVisible();
  await expect(page).toHaveURL("/");
  await expect(viewAsk).toHaveAttribute(
    "href",
    /^\/deployments\/[^/]+\?tab=asks#ask-/,
  );
  await viewAsk.click();
  await expect(
    page.getByText("Confirm the rollout owner", { exact: true }),
  ).toBeVisible();
});

test("show the Apple shortcut hint and confirm account and activity saves", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
  });
  await signIn(page);
  const trigger = page.getByRole("button", { name: /Search \/ Quick add/ });
  await expect(trigger).toContainText("⌘K");
  await trigger.click();
  await page.getByRole("option", { name: "New Account" }).click();
  const account = page.getByRole("dialog", { name: "New Account" });
  await account.getByLabel("Account name").fill("Quick Add Industries");
  await account.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Quick Add Industries" }),
  ).toBeVisible();
  const accountUrl = new URL(page.url());
  const viewAccount = page.getByRole("link", {
    name: "View account",
    exact: true,
  });
  await expect(
    page.getByRole("status").filter({ hasText: "Account created." }),
  ).toBeVisible();
  await expect(viewAccount).toHaveAttribute("href", accountUrl.pathname);
  await page.getByRole("button", { name: "Dismiss confirmation" }).click();
  await expect(viewAccount).toHaveCount(0);

  await trigger.click();
  await page.getByRole("option", { name: "Log Activity" }).click();
  const activity = page.getByRole("dialog", { name: "Log Activity" });
  await activity
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: "Quick Add Industries" });
  await activity.getByLabel("Summary").fill("Quick Add activity confirmation");
  await activity.getByRole("button", { name: "Log activity" }).click();
  const viewActivity = page.getByRole("link", {
    name: "View activity",
    exact: true,
  });
  await expect(
    page.getByRole("status").filter({ hasText: "Activity logged." }),
  ).toBeVisible();
  await expect(viewActivity).toHaveAttribute(
    "href",
    `${accountUrl.pathname}?tab=activity`,
  );
  await viewActivity.click();
  await expect(
    page.getByText("Quick Add activity confirmation", { exact: true }),
  ).toBeVisible();
});
