import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("a finished call is reviewed into the account timeline", async ({
  page,
}) => {
  await signIn(page);
  const listed = await page.request.get("/api/accounts");
  const { accounts } = (await listed.json()) as {
    accounts: { id: string; name: string }[];
  };
  const northstar = accounts.find((item) => item.name === "Northstar Health")!;

  const answer = await page.request.post("/api/live/query", {
    data: {
      accountId: northstar.id,
      question: "Is production on PrivateLink?",
    },
  });
  expect((await answer.json()).citations.length).toBeGreaterThan(0);

  const response = await page.request.post("/api/live/closeouts", {
    data: {
      key: randomUUID(),
      accountId: northstar.id,
      title: "Closeout e2e call",
      lines: [
        { speaker: "you", text: "We will send the retry limits." },
        { speaker: "them", text: "Can you add an audit export?" },
      ],
    },
  });
  expect(response.status()).toBe(201);

  await page.goto("/closeouts");
  const card = page.getByRole("region", { name: "Closeout e2e call" });
  await expect(
    card.getByText(/^Said on the call:.*audit export/),
  ).toBeVisible();
  await card.getByRole("button", { name: /^Approve Call activity/ }).click();
  await expect(card.getByText("Approved", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: /^Approve Follow-up/ }).click();
  await expect(card.getByText("Approved", { exact: true })).toHaveCount(2);

  await page.goto(`/accounts/${northstar.id}?tab=activity`);
  await expect(page.getByText("Closeout e2e call").first()).toBeVisible();
});
