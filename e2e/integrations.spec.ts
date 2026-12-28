import { expect, test } from "@playwright/test";
import { signIn, user } from "./auth";

const mock = "http://127.0.0.1:3023";

test("open Slack setup from the sidebar", async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  await nav.getByRole("link", { name: "Audit" }).click();
  await expect(page.getByRole("heading", { name: "Audit" })).toBeVisible();
  await nav.getByRole("link", { name: "Team" }).click();
  await expect(nav.getByRole("link", { name: "Team" })).toHaveAttribute(
    "aria-current",
    "page",
  );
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

test("connect mock Slack, map a channel, and capture reactions", async ({
  page,
  request,
}) => {
  const account = "Mockwell Labs";
  await signIn(page);
  await page.goto("/accounts");
  await page.getByRole("button", { name: "New account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Account name").fill(account);
  await dialog.getByLabel("Tier").selectOption("Enterprise");
  await dialog.getByLabel("FDE owner").selectOption({ label: user.name });
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("link", { name: account, exact: true }),
  ).toBeVisible();

  await page.goto("/integrations");
  await page.getByRole("link", { name: "Add to Slack" }).click();
  await expect(page.getByText("Slack connected.")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Channel" })
    .selectOption({ label: "#ext-beta (Slack Connect)" });
  await page
    .getByRole("combobox", { name: "Account" })
    .selectOption({ label: account });
  await page.getByRole("button", { name: "Map channel" }).click();
  await expect(
    page.getByRole("button", { name: "Sync #ext-beta" }),
  ).toBeVisible();

  const channel = "C0BETA0001";
  const posted = await request.post(`${mock}/mock/message`, {
    form: { channel, user: "U0CUST0001", text: "Please add audit exports" },
  });
  const { ts } = (await posted.json()) as { ts: string };
  for (const reaction of ["rigour", "rigour_followup"])
    await request.post(`${mock}/mock/reaction`, {
      form: { channel, ts, user: "U0FDE00001", reaction },
    });
  await request.post(`${mock}/mock/message`, {
    form: { channel, user: "U0FDE00001", text: "On it" },
  });

  await expect(async () => {
    await page.reload();
    await page.getByRole("button", { name: "Sync #ext-beta" }).click();
    await page.reload();
    await expect(page.getByText(/History synced through/)).toBeVisible({
      timeout: 1000,
    });
  }).toPass();

  await page.getByRole("link", { name: account }).click();
  const tabs = page.getByRole("navigation", { name: "Detail sections" });
  await tabs.getByRole("link", { name: "Asks" }).click();
  await expect(page).toHaveURL(/tab=asks/);
  await expect(async () => {
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Please add audit exports" }),
    ).toBeVisible({ timeout: 1000 });
  }).toPass();
  await tabs.getByRole("link", { name: "Activity" }).click();
  await expect(
    page
      .getByRole("region", { name: "Open follow-ups" })
      .getByText(/Please add audit exports/),
  ).toBeVisible();
});
