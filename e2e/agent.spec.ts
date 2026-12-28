import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("the agent cites sources and saves a draft only on approval", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Accounts" }).first().click();
  await page.getByRole("link", { name: "Northstar Health" }).first().click();
  await expect(
    page.getByRole("heading", { name: "Northstar Health" }),
  ).toBeVisible();

  await page.keyboard.press("Control+j");
  const agent = page.getByRole("dialog", { name: "Context agent" });
  await expect(agent.getByText("Scope: Northstar Health")).toBeVisible();
  const message = agent.getByRole("textbox", { name: "Message the agent" });
  await message.fill("What is deployed?");
  await message.press("Enter");
  await expect(
    agent.getByRole("list", { name: "Citations" }).getByRole("link").first(),
  ).toBeVisible();

  const title = "Confirm the agent approval flow";
  await message.fill(`Create an ask: ${title}`);
  await message.press("Enter");
  const card = agent.getByRole("region", { name: "Proposed Ask" });
  await expect(card.getByText(title)).toBeVisible();

  const asks = page.url().split("?")[0] + "?tab=asks";
  const other = await page.context().newPage();
  await other.goto(asks);
  await expect(
    other.getByRole("heading", { name: "Northstar Health" }),
  ).toBeVisible();
  await expect(other.getByText(title)).toHaveCount(0);

  await card.getByRole("button", { name: "Approve" }).click();
  await expect(card.getByText("Ask saved.")).toBeVisible();
  await other.reload();
  await expect(other.getByText(title).first()).toBeVisible();

  await page.keyboard.press("Control+j");
  await expect(agent).toBeHidden();
});

test("the send icon submits a message and re-enables it for retry on error", async ({
  page,
}) => {
  await signIn(page);
  const reply = Promise.withResolvers<void>();
  await page.route("**/api/agent", async (route) => {
    await reply.promise;
    await route.fulfill({ status: 503, json: { error: "Agent unavailable." } });
  });

  await page.getByRole("button", { name: /^Ask agent/ }).click();
  const agent = page.getByRole("dialog", { name: "Context agent" });
  const message = agent.getByRole("textbox", { name: "Message the agent" });
  const send = agent.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeDisabled();
  await expect(send).toHaveText("");
  await message.fill("   ");
  await expect(send).toBeDisabled();

  const prompt = "What is blocked?";
  await message.fill(prompt);
  const request = page.waitForRequest("**/api/agent");
  try {
    await send.click();
    expect((await request).postDataJSON()).toMatchObject({
      messages: [{ role: "user", content: prompt }],
    });
    await expect(message).toHaveValue("");
    await message.fill("A second message while waiting");
    await expect(send).toBeDisabled();
  } finally {
    reply.resolve();
  }

  await expect(agent.getByRole("alert")).toHaveText("Agent unavailable.");
  await expect(message).toHaveValue(prompt);
  await expect(send).toBeEnabled();
});

test("clicking outside closes the command palette and the agent panel", async ({
  page,
}) => {
  await signIn(page);
  for (const [open, name] of [
    ["Control+k", "Search and quick add"],
    ["Control+j", "Context agent"],
  ]) {
    const dialog = page.getByRole("dialog", { name });
    // The shortcut listener only exists once the page has hydrated.
    await expect(async () => {
      await page.keyboard.press(open);
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    await dialog.click({ position: { x: 8, y: 200 } });
    await expect(dialog).toBeVisible();
    await page.mouse.click(10, 300);
    await expect(dialog).toBeHidden();
  }
});

for (const [device, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["mobile", { width: 375, height: 667 }],
] as const) {
  test(`the header opens the agent from the top right on ${device}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await signIn(page);

    const trigger = page.getByRole("button", { name: /^Ask agent/ });
    await expect(page.getByRole("banner").locator(trigger)).toBeVisible();
    await expect(page.getByRole("complementary").locator(trigger)).toHaveCount(
      0,
    );
    const box = (await trigger.boundingBox())!;
    expect(box.x + box.width).toBeGreaterThan(viewport.width - 48);
    expect(box.y).toBeLessThan(64);

    await trigger.click();
    const agent = page.getByRole("dialog", { name: "Context agent" });
    await expect(
      agent.getByRole("textbox", { name: "Message the agent" }),
    ).toBeFocused();
    await agent.getByRole("button", { name: "Close agent" }).click();
    await expect(agent).toBeHidden();
  });
}
