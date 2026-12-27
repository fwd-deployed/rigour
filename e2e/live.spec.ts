import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("Rigour Live gets cards for what is said on a call", async ({ page }) => {
  await signIn(page);
  const listed = await page.request.get("/api/accounts");
  const { accounts } = (await listed.json()) as {
    accounts: { id: string; name: string }[];
  };
  const northstar = accounts.find((item) => item.name === "Northstar Health")!;

  const response = await page.request.post("/api/live/context", {
    data: {
      accountId: northstar.id,
      lines: [
        "Is production on PrivateLink?",
        "We also need a Salesforce sync.",
      ],
      model: true,
    },
  });
  expect(response.status()).toBe(200);
  const { cards } = await response.json();
  expect(cards).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ title: "Not in scope: Salesforce" }),
      expect.objectContaining({ kind: "deployment" }),
    ]),
  );
});
