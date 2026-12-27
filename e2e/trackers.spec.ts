import { expect, test } from "@playwright/test";
import { githubMerged, githubRequest } from "../mock-trackers/fixtures";
import { signIn } from "./auth";

test("a merged pull request completes the linked ask", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(page.getByText("/api/github/webhook")).toBeVisible();

  // Session cookies are Secure, so API calls go through the browser.
  const api = (path: string, data?: object) =>
    page.evaluate(
      async ([path, body]) => {
        const response = await fetch(path!, {
          method: body ? "POST" : "GET",
          headers: { "Content-Type": "application/json" },
          body,
        });
        return response.json();
      },
      [path, data && JSON.stringify(data)],
    );
  const { account } = await api("/api/accounts", {
    name: "Trackwell",
    tier: "Enterprise",
  });
  const pull = "https://github.com/trackwell/app/pull/7";
  await api("/api/asks", {
    accountId: account.id,
    title: "Ship SCIM sync",
    kind: "Blocker",
    waitingOn: "Core Product",
    status: "Blocked",
    priority: "P1",
    externalUrl: pull,
  });

  const { path, body, headers } = githubRequest(
    githubMerged(pull, "Add SCIM"),
    "e2e-github-secret",
  );
  const delivered = await page.request.post(path, { data: body, headers });
  expect(await delivered.json()).toEqual({ completed: 1 });

  const { asks } = await api(`/api/asks?accountId=${account.id}`);
  expect(asks[0].status).toBe("Done");
  await page.goto(`/accounts/${account.id}?tab=activity`);
  await expect(
    page.getByText(/GitHub trackwell\/app#7 merged: Add SCIM/),
  ).toBeVisible();
});
