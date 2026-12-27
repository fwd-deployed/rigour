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
