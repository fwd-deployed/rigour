import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { SESSION_COOKIE } from "../src/lib/auth";
import { fillCredentials, signIn, user } from "./auth";

async function verificationLinks() {
  const log = await readFile("test-results/hosted-verification.log", "utf8");
  return (
    log.match(
      /http:\/\/127\.0\.0\.1:3024\/verify-email\?token=[A-Za-z0-9_-]{43}/g,
    ) ?? []
  );
}

test("hosted workspace signup, email verification, and server-side logout", async ({
  page,
  request,
}) => {
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(user.name);
  await fillCredentials(page);
  await page.getByLabel("Workspace name (optional)").fill("Hosted E2E Team");
  await page.getByRole("button", { name: "Create workspace account" }).click();
  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
  expect((await request.get("/api/auth/me")).status()).toBe(401);
  expect(
    (await page.context().cookies()).some(
      (cookie) => cookie.name === SESSION_COOKIE,
    ),
  ).toBe(false);
  await expect.poll(async () => (await verificationLinks()).length).toBe(1);

  const blocked = await request.post("/api/auth/login", {
    data: { email: user.email, password: user.password },
  });
  expect(blocked.status()).toBe(403);
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByRole("status")).toContainText("we’ll send a new link");
  expect(await verificationLinks()).toHaveLength(1);

  const [link] = await verificationLinks();
  if (!link) throw new Error("The verification email did not include a link.");
  await page.goto(link);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Email verified. You can now sign in.",
  );
  const token = new URL(link).searchParams.get("token");
  expect(
    (
      await request.post("/api/auth/verify-email", { data: { token } })
    ).status(),
  ).toBe(400);

  await signIn(page);
  const { user: signedIn } = await (
    await page.request.get("/api/auth/me")
  ).json();
  expect(signedIn).toMatchObject({
    email: user.email,
    workspaceId: expect.any(String),
    emailVerifiedAt: expect.any(String),
  });
  const session = (await page.context().cookies()).find(
    (cookie) => cookie.name === SESSION_COOKIE,
  )!;
  expect(session.httpOnly).toBe(true);
  await page.getByRole("button", { name: /Account menu for/ }).click();
  await page.getByRole("button", { name: "Sign Out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  const replay = await request.get("/api/auth/me", {
    headers: { cookie: `${SESSION_COOKIE}=${session.value}` },
  });
  expect(replay.status()).toBe(401);
});

test("surfaces signup and resend delivery failures", async ({ page }) => {
  await page.route("**/api/auth/signup", (route) =>
    route.fulfill({
      status: 201,
      json: { verificationRequired: true, verificationEmailSent: false },
    }),
  );
  await page.route("**/api/auth/resend-verification", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: "Could not send the verification email. Try again in a minute.",
      },
    }),
  );
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(user.name);
  await fillCredentials(page);
  await page.getByRole("button", { name: "Create workspace account" }).click();
  const alert = page
    .getByRole("region", { name: "Create a Rigour Workspace" })
    .getByRole("alert");
  await expect(alert).toContainText(
    "Your account was created, but we couldn’t send the verification email.",
  );
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(alert).toHaveText(
    "Could not send the verification email. Try again in a minute.",
  );
});
