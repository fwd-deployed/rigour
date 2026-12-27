import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("uses the same tooltip styling for sidebar, scope, and row actions", async ({
  page,
}) => {
  await signIn(page);
  const controls = [
    page.getByRole("button", { name: "Resolve", exact: true }).first(),
    page.getByRole("link", { name: "Open Kestrel Energy", exact: true }),
    page.getByRole("button", { name: /Account menu for/ }),
    page.getByRole("link", { name: "My Accounts", exact: true }),
  ];

  async function hoverTooltip(control: (typeof controls)[number]) {
    await control.hover();
    return control.evaluate((element) => {
      const style = getComputedStyle(element, "::after");
      return {
        content: style.content,
        appearance: [
          style.fontSize,
          style.fontWeight,
          style.lineHeight,
          style.padding,
          style.borderRadius,
          style.backgroundColor,
          style.color,
          style.height,
        ],
      };
    });
  }

  const reference = await hoverTooltip(controls[0]);
  expect(reference.content).toBe('"Resolve"');
  for (const control of controls.slice(1)) {
    const label = await control.getAttribute("data-tooltip");
    expect(label).toBeTruthy();
    const tooltip = await hoverTooltip(control);
    expect(tooltip.content).toBe(JSON.stringify(label));
    expect(tooltip.appearance).toEqual(reference.appearance);
  }
  await page.getByRole("button", { name: /Account menu for/ }).click();
  const displayMode = await hoverTooltip(
    page
      .getByRole("region", { name: "Account actions" })
      .getByRole("button", { name: "Switch to Night Stone" }),
  );
  expect(displayMode.content).toBe('"Switch to Night Stone"');
  expect(displayMode.appearance).toEqual(reference.appearance);
});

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
  const resolved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.startsWith("/api/asks/"),
  );
  await blocker.getByRole("button", { name: "Resolve" }).click();
  expect((await resolved).ok()).toBe(true);
  await expect(blocker).toHaveCount(0);
  await page.reload();
  await expect(followUp).toHaveCount(0);
  await expect(blocker).toHaveCount(0);
});
