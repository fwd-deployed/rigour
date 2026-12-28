import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "@playwright/test";
import { signIn } from "./auth";
import { formerMemberToken, otherWorkspaceMarker } from "./mcp-fixtures";

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
) {
  const result = await client.callTool({ name, arguments: args });
  const [{ text }] = result.content as { text: string }[];
  expect(result.isError, text).toBeFalsy();
  return JSON.parse(text);
}

test("a coding agent reads and records through MCP", async ({
  page,
  baseURL,
}) => {
  await signIn(page);
  await page.goto("/integrations");
  await page.getByLabel("Token name").fill("E2E agent");
  await page.getByRole("button", { name: "Create token" }).click();
  const token = await page.getByText(/^rgr_/).innerText();

  const http = new Client({ name: "e2e-http", version: "1" });
  await http.connect(
    new StreamableHTTPClientTransport(new URL("/api/mcp", baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  const account = "Northstar Health";
  const context = await call(http, "get_account_context", { account });
  expect(context.useCases[0]).toHaveProperty("openAsks");
  const topology = await call(http, "get_deployment_topology", { account });
  expect(topology.deployments.length).toBeGreaterThan(0);
  const found = await call(http, "search_context", {
    query: "PrivateLink",
    account,
  });
  expect(found.results.length).toBeGreaterThan(0);
  await http.close();

  const stdio = new Client({ name: "e2e-stdio", version: "1" });
  await stdio.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["mcp/stdio.mjs"],
      env: { RIGOUR_URL: baseURL!, RIGOUR_MCP_TOKEN: token },
    }),
  );
  expect((await stdio.listTools()).tools).toHaveLength(5);
  await call(stdio, "create_ask", { account, title: "Ask from MCP e2e" });
  await call(stdio, "log_milestone", {
    account,
    summary: "Milestone from MCP e2e",
  });
  await stdio.close();

  await page.goto(`/accounts/${context.account.id}?tab=activity`);
  await expect(page.getByText("Milestone from MCP e2e")).toBeVisible();
  await page.goto(`/accounts/${context.account.id}?tab=asks`);
  await expect(page.getByText("Ask from MCP e2e")).toBeVisible();

  await page.goto("/integrations");
  await page.getByLabel("Token name").fill("E2E spare");
  await page.getByRole("button", { name: "Create token" }).click();
  const spare = page.getByText(/^rgr_/);
  await expect(spare).toBeVisible();

  // Revoking another token keeps the new one on screen; revoking it does not.
  await page.getByRole("button", { name: "Revoke E2E agent" }).click();
  await expect(
    page.getByRole("button", { name: "Revoke E2E agent" }),
  ).toBeHidden();
  await expect(spare).toBeVisible();
  await page.getByRole("button", { name: "Revoke E2E spare" }).click();
  await expect(spare).toBeHidden();
});

test("MCP stays in its workspace and honors read-only and removed members", async ({
  page,
  baseURL,
  request,
}) => {
  await signIn(page);
  await page.goto("/integrations");
  await page.getByLabel("Token name").fill("E2E reader");
  await page.getByLabel("Access").selectOption("read");
  await page.getByLabel("Expires").selectOption("30");
  await page.getByRole("button", { name: "Create token" }).click();
  const token = await page.getByText(/^rgr_/).innerText();
  await expect(
    page.getByRole("listitem").filter({ hasText: "E2E reader" }),
  ).toContainText("read only, expires");

  const reader = new Client({ name: "e2e-reader", version: "1" });
  await reader.connect(
    new StreamableHTTPClientTransport(new URL("/api/mcp", baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  // Another workspace has an account of the same name.
  const found = await call(reader, "search_context", {
    query: `PrivateLink ${otherWorkspaceMarker}`,
    account: "Northstar Health",
  });
  expect(found.results.length).toBeGreaterThan(0);
  expect(JSON.stringify(found)).not.toContain(otherWorkspaceMarker);

  const refused = await reader.callTool({
    name: "create_ask",
    arguments: { account: "Northstar Health", title: "Not allowed" },
  });
  expect(refused.isError).toBe(true);
  expect(JSON.stringify(refused.content)).toContain("write scope");
  await reader.close();

  const removed = await request.post("/api/mcp", {
    headers: { Authorization: `Bearer ${formerMemberToken}` },
    data: {},
  });
  expect(removed.status()).toBe(401);
  await page.getByRole("button", { name: "Revoke E2E reader" }).click();
  await expect(
    page.getByRole("button", { name: "Revoke E2E reader" }),
  ).toBeHidden();
});
