import { expect, test } from "@playwright/test";
import { signIn, user } from "./auth";

test("create an account, contact, deployment, blocker, and linked follow-up", async ({
  page,
}) => {
  const account = "Playback Industries";
  const contact = "Taylor Playback";
  const deployment = "Playback onboarding pilot";
  const ask = "Approve pilot access";
  const followUp = "Confirm pilot access with Taylor";

  await signIn(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: "New account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Account name").fill(account);
  await dialog.getByLabel("Tier").selectOption("Enterprise");
  await dialog.getByLabel("FDE owner").selectOption({ label: user.name });
  await dialog.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("link", { name: account, exact: true }).click();
  await expect(page.getByRole("heading", { name: account })).toBeVisible();
  const accountUrl = page.url();
  await page.getByRole("button", { name: "Add contact" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(contact);
  await dialog.getByLabel("Persona").selectOption("Champion");
  await dialog.getByRole("button", { name: "Add contact" }).click();
  await expect(page.getByText(contact, { exact: true })).toBeVisible();

  await page.goto("/deployments");
  await page.getByRole("button", { name: "New deployment" }).click();
  await dialog
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: account });
  await dialog.getByLabel("Title (use case)").fill(deployment);
  await dialog.getByLabel("FDE owner").selectOption({ label: user.name });
  await dialog.getByRole("button", { name: "Create deployment" }).click();
  await page.getByRole("link", { name: deployment, exact: true }).click();
  await expect(page.getByRole("heading", { name: deployment })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Detail sections" });
  await tabs.getByRole("link", { name: "Asks" }).click();
  await page.getByRole("button", { name: "New ask" }).click();
  await dialog.getByLabel("Title", { exact: true }).fill(ask);
  await dialog
    .getByRole("combobox", { name: "Kind", exact: true })
    .selectOption("Blocker");
  await dialog
    .getByRole("combobox", { name: "Priority", exact: true })
    .selectOption("P0");
  await dialog.getByRole("button", { name: "Save ask" }).click();
  await expect(page.getByText(ask, { exact: true })).toBeVisible();

  await tabs.getByRole("link", { name: "Activity" }).click();
  await page.getByRole("button", { name: "Log activity" }).click();
  await dialog
    .getByRole("combobox", { name: "Kind", exact: true })
    .selectOption("Follow-up");
  await dialog.getByLabel("Summary (Markdown)").fill(followUp);
  await dialog.getByLabel("Ask (optional)").selectOption({ label: ask });
  await dialog.getByRole("button", { name: "Save activity" }).click();
  const openFollowUps = page.getByRole("region", { name: "Open follow-ups" });
  await expect(
    openFollowUps.getByText(followUp, { exact: true }),
  ).toBeVisible();

  await page.goto(accountUrl);
  const lastActivity = page.locator("time[data-tooltip]");
  const exactDate = (await lastActivity.getAttribute("data-tooltip"))!;
  await expect(lastActivity).toHaveAttribute("aria-label", exactDate);
  await expect(lastActivity).toHaveAttribute("tabindex", "0");
  await page.mouse.move(0, 0);
  await lastActivity.focus();
  await expect(lastActivity).toBeFocused();
  expect(
    await lastActivity.evaluate(
      (element) => getComputedStyle(element, "::after").content,
    ),
  ).toBe(JSON.stringify(exactDate));
  await expect(
    page.getByRole("link", { name: deployment, exact: true }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "Asks" }).click();
  await expect(page.getByText(ask, { exact: true })).toBeVisible();
  await tabs.getByRole("link", { name: "Activity" }).click();
  await expect(
    openFollowUps.getByText(followUp, { exact: true }),
  ).toBeVisible();
});
