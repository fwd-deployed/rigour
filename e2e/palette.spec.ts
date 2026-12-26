import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("navigate to a search result and create an ask from the command palette", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("button", { name: /Search \/ Quick add/ }).focus();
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
  await dialog.getByRole("button", { name: "Create ask" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("Confirm the rollout owner", { exact: true }),
  ).toBeVisible();
});
