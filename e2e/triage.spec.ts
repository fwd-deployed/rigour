import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("sign in, scope Monday Triage, complete a follow-up and resolve a blocker", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page);

  const followUps = page.getByRole("region", {
    name: "Overdue & upcoming follow-ups",
  });
  const blockers = page.getByRole("region", { name: "Active blockers" });
  const followUp = followUps
    .getByRole("listitem")
    .filter({ hasText: "Check with customer IT on firewall approval." });
  const blocker = blockers
    .getByRole("listitem")
    .filter({ hasText: "Approve staging firewall rule" });
  await expect(followUp).toBeVisible();
  await expect(blocker).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Quiet accounts" })
      .getByRole("link", { name: "Kestrel Energy", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Upcoming go-lives" })
      .getByRole("link", { name: "Safety escalation evals", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Upcoming go-lives" })
      .getByRole("link", { name: "Clinical intake triage", exact: true }),
  ).toHaveCount(0);

  const scope = page.getByRole("navigation", { name: "Triage scope" });
  await scope.getByRole("link", { name: "My Accounts" }).click();
  await expect(page).toHaveURL(/scope=mine$/);
  await expect(followUp).toHaveCount(0);
  await expect(blocker).toHaveCount(0);
  await scope.getByRole("link", { name: "All", exact: true }).click();
  await expect(followUp).toBeVisible();

  await followUp.getByRole("button", { name: "Mark Done" }).click();
  await expect(followUp).toHaveCount(0);
  await blocker.getByRole("button", { name: "Resolve" }).click();
  await expect(blocker).toHaveCount(0);
  await page.reload();
  await expect(followUp).toHaveCount(0);
  await expect(blocker).toHaveCount(0);
});
