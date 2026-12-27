import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("filter Product Feedback, download its digest, and preview deployment status", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/feedback");
  await expect(
    page.getByRole("heading", { name: "Product Feedback" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Apply filters" }).click();
  await page
    .getByRole("region", { name: "Filter by", exact: true })
    .getByRole("button", { name: "Issue Link", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Filter by Issue Link", exact: true })
    .getByRole("link", { name: "Linked to issue", exact: true })
    .click();
  await expect(page).toHaveURL(/\/feedback\?linked=linked$/);
  const ask = page.getByRole("link", {
    name: "Support audit log export",
    exact: true,
  });
  await expect(ask).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Export dispatch audit history" }),
  ).toHaveCount(0);
  await page.getByText("Preview Markdown", { exact: true }).click();
  const preview = page.locator("pre");
  await expect(preview).toContainText("Issue link: Linked to issue");
  await expect(preview).toContainText("Support audit log export");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download .md" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^rigour-product-feedback-\d{4}-\d{2}-\d{2}\.md$/,
  );
  expect(await readFile(await download.path(), "utf8")).toBe(
    await preview.textContent(),
  );

  await page
    .getByRole("link", { name: "Safety escalation evals", exact: true })
    .click();
  await page.getByRole("button", { name: "Export Status" }).click();
  const status = page
    .getByRole("dialog", { name: "Markdown status export" })
    .locator("pre");
  await expect(status).toContainText(
    "# Safety escalation evals — Deployment Status",
  );
  await expect(status).toContainText("## Open Blockers & Asks");
  await expect(status).toContainText(
    "Confirm the escalation holdout set with Priya.",
  );
});
