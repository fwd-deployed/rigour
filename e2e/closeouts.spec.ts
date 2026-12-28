import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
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

test("an uploaded VTT closeout is searchable after approval", async ({
  page,
  baseURL,
}) => {
  await signIn(page);
  await page.goto("/settings/team");
  await page
    .getByRole("checkbox", { name: "Index approved call summaries" })
    .check();
  await page.getByRole("button", { name: "Save closeout settings" }).click();
  await expect(page.getByText("Closeout settings saved.")).toBeVisible();

  const account = "Northstar Health";
  const title = "Aurorabeacon rollout call";
  const question = "Can you add the aurorabeacon audit export?";
  await page.goto("/closeouts");
  await page.getByRole("link", { name: "New closeout" }).click();
  const [accountId] = await page
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: account });
  await page
    .getByRole("combobox", { name: "Use case (optional)", exact: true })
    .selectOption({ label: "Safety escalation evals" });
  await page.getByLabel("Call title").fill(title);
  await page.getByLabel("Upload transcript", { exact: false }).setInputFiles({
    name: "customer-call.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from(
      [
        "WEBVTT",
        "00:00.100 --> 00:02.000\n<v Host>We will send the rollout plan.</v>",
        `00:02.100 --> 00:04.000\n<v Customer>${question}</v>`,
      ].join("\n\n"),
    ),
  });
  await expect(
    page.getByText("customer-call.vtt: 2 parsed lines."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Draft closeout" }).click();
  await expect(page).toHaveURL("/closeouts");

  const queue = page.getByRole("region", { name: title });
  for (const [index, label] of [
    "Call activity",
    "Ask",
    "Follow-up",
  ].entries()) {
    await queue
      .getByRole("button", { name: new RegExp(`^Approve ${label}:`) })
      .click();
    await expect(queue.getByText("Approved", { exact: true })).toHaveCount(
      index + 1,
    );
  }

  await page.goto(`/accounts/${accountId}?tab=context`);
  const search = page.getByRole("searchbox", { name: "Search context" });
  await search.fill("aurorabeacon");
  await search.press("Enter");
  const summary = page
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(summary).toContainText("Meeting");
  await expect(summary).toContainText(`Customer raised: ${question}`);

  await page.goto("/integrations");
  await page.getByLabel("Token name").fill("Closeout search reader");
  await page.getByLabel("Access").selectOption("read");
  await page.getByRole("button", { name: "Create token" }).click();
  const token = await page.getByText(/^rgr_/).innerText();
  const client = new Client({ name: "closeouts-e2e", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/api/mcp", baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  try {
    const result = await client.callTool({
      name: "search_context",
      arguments: { query: "aurorabeacon", account },
    });
    const [{ text }] = result.content as { text: string }[];
    expect(result.isError, text).toBeFalsy();
    expect(JSON.parse(text).results).toContainEqual({
      source: "meeting",
      url: `/accounts/${accountId}?tab=activity`,
      content: `${title}\n\nCall of 2 transcribed lines. Customer raised: ${question}`,
    });
  } finally {
    await client.close();
  }
  await page
    .getByRole("button", { name: "Revoke Closeout search reader" })
    .click();
  await page.goto("/settings/team");
  await page
    .getByRole("checkbox", { name: "Index approved call summaries" })
    .uncheck();
  await page.getByRole("button", { name: "Save closeout settings" }).click();
  await expect(page.getByText("Closeout settings saved.")).toBeVisible();
});
