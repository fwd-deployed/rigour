import { expect, test } from "@playwright/test";
import { signIn } from "./auth";

test("filters and manages infrastructure deployments without changing use cases", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(
    "/deployments?deploymentType=Dedicated+SaaS&cloudProvider=AWS",
  );
  await expect(
    page.getByRole("link", {
      name: "Northstar Production — Dedicated US East",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Meridian Dispatch Staging" }),
  ).toHaveCount(0);
  await page
    .getByRole("link", { name: "Northstar Production — Dedicated US East" })
    .click();
  await expect(
    page.getByRole("heading", { name: "AWS PrivateLink" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Clinical intake triage" }),
  ).toHaveAttribute("href", /^\/use-cases\//);
  await page.getByRole("link", { name: "Northstar Health" }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Detail sections" })
      .getByRole("link", { name: "Deployments" }),
  ).toHaveAttribute("aria-current", "page");

  await page.getByRole("button", { name: "New deployment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Topology workflow test");
  await dialog.getByLabel("Deployment type").selectOption("SaaS");
  await dialog.getByLabel("Cloud provider").selectOption("GCP");
  await dialog.getByLabel("Environment").selectOption("Staging");
  await dialog.getByLabel("Status").selectOption("Provisioning");
  await dialog
    .getByLabel("Networking stack (Markdown)")
    .fill("TLS ingress only.");
  await dialog.getByRole("button", { name: "Add connector" }).click();
  const connector = dialog.getByRole("group", { name: "Connector 1" });
  await connector.getByLabel("Name").fill("Test API");
  await connector.getByLabel("Kind").fill("OAuth");
  await connector.getByLabel("Endpoint or target").fill("api.example.com");
  await connector.getByLabel("Status").fill("Active");
  await dialog.getByRole("button", { name: "Create deployment" }).click();
  await page.getByRole("link", { name: "Topology workflow test" }).click();
  await expect(page.getByText("TLS ingress only.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Test API" })).toBeVisible();
  await page.getByRole("button", { name: "Edit deployment" }).click();
  await dialog
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Active");
  await dialog.getByRole("button", { name: "Remove connector 1" }).click();
  const patch = page.waitForRequest(
    (request) =>
      request.method() === "PATCH" &&
      request.url().includes("/api/deployments/"),
  );
  await dialog.getByRole("button", { name: "Save deployment" }).click();
  expect((await patch).postDataJSON()).toEqual({
    status: "Active",
    connectors: [],
  });
  await expect(page.getByText("No connectors or private links.")).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete deployment" }).click();
  await dialog.getByRole("button", { name: "Delete deployment" }).click();
  await expect(page).toHaveURL(/\/deployments$/);
  await expect(
    page.getByRole("link", { name: "Topology workflow test" }),
  ).toHaveCount(0);
});

test("distinguishes identically named deployment options for a use case", async ({
  page,
}) => {
  await signIn(page);
  const { deployments } = await (
    await page.request.get("/api/deployments?q=Northstar")
  ).json();
  const { accountId } = deployments[0];
  const name = "Duplicate topology";
  const ids: string[] = [];
  try {
    for (const environment of ["Production", "Staging"]) {
      const response = await page.request.post("/api/deployments", {
        data: {
          accountId,
          name,
          deploymentType: "SaaS",
          cloudProvider: "AWS",
          status: "Active",
          environment,
        },
      });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).deployment.id);
    }
    await page.goto("/use-cases");
    await page.getByRole("button", { name: "New use case" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: "Account", exact: true })
      .selectOption({ label: "Northstar Health" });
    const selector = dialog.getByRole("combobox", {
      name: "Deployment (optional)",
    });
    for (const id of ids) {
      await expect(
        selector.getByRole("option", { name: `${name} (${id.slice(-8)})` }),
      ).toHaveAttribute("value", id);
    }
  } finally {
    await Promise.all(
      ids.map((id) =>
        page.request
          .delete(`/api/deployments/${id}`, { timeout: 3000 })
          .catch(() => {}),
      ),
    );
  }
});
