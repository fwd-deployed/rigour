import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("index a Markdown source and topology, then search them", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Accounts" }).first().click();
  await page.getByRole("link", { name: "Northstar Health" }).first().click();
  await page.getByRole("link", { name: "Context" }).click();

  const url = "https://docs.northstar.example/runbook.md";
  await page.getByRole("textbox", { name: "Source URL" }).fill(url);
  await page.getByRole("button", { name: "Add source" }).click();
  await expect(
    page.getByRole("button", { name: `Remove ${url}` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Index now" }).click();
  await expect(page.getByText(/^Indexed \d+ documents\.$/)).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search context" });
  const results = page.getByRole("list", { name: "Search results" });
  await search.fill("safety regression");
  await search.press("Enter");
  await expect(results.getByRole("link", { name: url })).toBeVisible();
  await search.fill("PrivateLink");
  await search.press("Enter");
  await expect(results.getByText("Deployment topology").first()).toBeVisible();

  await page
    .getByRole("textbox", { name: "Question" })
    .fill("What blocks a safety regression release?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Citations" }).getByRole("link", {
      name: url,
    }),
  ).toBeVisible();
});

test("switch the chat provider in workspace settings", async ({ page }) => {
  await signIn(page);
  await page.goto("/integrations");
  const provider = page.getByRole("combobox", { name: "Chat provider" });
  await provider.selectOption("anthropic");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await expect(page.getByText(/Answers use Anthropic/)).toBeVisible();
  await provider.selectOption("");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText(/Answers use Mock/)).toBeVisible();

  const mode = page.getByRole("combobox", { name: "AI mode" });
  const model = page.getByRole("textbox", { name: "Chat model" });
  const save = page.getByRole("button", { name: "Save AI settings" });

  await provider.selectOption("anthropic");
  await model.fill("claude-e2e");
  await provider.selectOption("openai");
  await expect(model).toHaveValue("");

  await mode.selectOption("ollama");
  await expect(provider).toHaveValue("");
  await expect(provider.locator("option")).toHaveText([
    "Mode default",
    /Ollama/,
  ]);

  await mode.selectOption("managed");
  await expect(provider.locator("option")).toHaveText(["Mode default"]);
  await expect(model).toBeDisabled();
  await save.click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
  await page.reload();
  await expect(mode).toHaveValue("managed");
  await expect(provider).toHaveValue("");

  await mode.selectOption("");
  await save.click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();
});
