import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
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

test("resets a password and revokes existing sessions", async ({
  page,
  request,
}) => {
  const account = {
    ...user,
    email: "reset-owner@example.test",
    workspaceName: "Reset E2E",
  };
  const newPassword = "A-New-Local-Playwright-Password";
  async function emailLink(path: "verify-email" | "reset-password") {
    const log = await readFile("test-results/hosted-verification.log", "utf8");
    return log
      .split(`[email] To: ${account.email}\n`)
      .slice(1)
      .flatMap((message) => message.split("\n"))
      .find((line) => line.startsWith(`http://127.0.0.1:3024/${path}?token=`));
  }

  expect(
    (await request.post("/api/auth/signup", { data: account })).status(),
  ).toBe(201);
  await expect.poll(() => emailLink("verify-email")).toBeTruthy();
  const verification = new URL((await emailLink("verify-email"))!);
  expect(
    (
      await request.post("/api/auth/verify-email", {
        data: { token: verification.searchParams.get("token") },
      })
    ).status(),
  ).toBe(200);
  const login = { email: account.email, password: account.password };
  for (const client of [page.request, request])
    expect(
      (await client.post("/api/auth/login", { data: login })).status(),
    ).toBe(200);
  const session = (await page.context().cookies()).find(
    ({ name }) => name === SESSION_COOKIE,
  )!;

  await page.goto("/reset-password");
  await expect(
    page.getByText("This reset link is missing a token."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Request a new link" }).click();
  await page.getByLabel("Work email").fill(account.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "If an account exists for that email, we’ve sent a password reset link.",
  );
  await expect.poll(() => emailLink("reset-password")).toBeTruthy();
  const link = (await emailLink("reset-password"))!;
  await page.goto(link);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Password reset. You can now sign in with your new password.",
  );
  await expect(page).toHaveURL(/\/reset-password$/);
  expect(
    (await page.context().cookies()).some(
      ({ name }) => name === SESSION_COOKIE,
    ),
  ).toBe(false);
  expect((await request.get("/api/auth/me")).status()).toBe(401);
  expect(
    (
      await request.get("/api/auth/me", {
        headers: { cookie: `${SESSION_COOKIE}=${session.value}` },
      })
    ).status(),
  ).toBe(401);
  expect(
    (await request.post("/api/auth/login", { data: login })).status(),
  ).toBe(401);
  expect(
    (
      await request.post("/api/auth/login", {
        data: { ...login, password: newPassword },
      })
    ).status(),
  ).toBe(200);

  await page.goto(link);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Reset password" }).click();
  const error = "This password reset link is invalid or has expired.";
  await expect(
    page.getByRole("alert").filter({ hasText: error }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await expect(
    page.getByRole("link", { name: "Forgot password?" }),
  ).toHaveAttribute("href", "/forgot-password");
});

test("invites a teammate and enforces the workspace role matrix with real sessions", async ({
  page,
  request,
}) => {
  const owner = {
    ...user,
    email: "invite-owner@example.test",
    workspaceName: "Invite E2E Team",
  };
  const email = "invite-viewer@example.test";
  const emailLink = async (to: string, route: string) => {
    const log = await readFile("test-results/hosted-verification.log", "utf8");
    return log
      .split(`[email] To: ${to}\n`)
      .slice(1)
      .flatMap((message) => message.split("\n"))
      .find((line) => line.startsWith(`http://127.0.0.1:3024/${route}?token=`));
  };
  expect(
    (await request.post("/api/auth/signup", { data: owner })).status(),
  ).toBe(201);
  await expect.poll(() => emailLink(owner.email, "verify-email")).toBeTruthy();
  const verification = new URL((await emailLink(owner.email, "verify-email"))!);
  expect(
    (
      await request.post("/api/auth/verify-email", {
        data: { token: verification.searchParams.get("token") },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post("/api/auth/login", {
        data: { email: owner.email, password: owner.password },
      })
    ).status(),
  ).toBe(200);
  const { user: signedIn } = await (await request.get("/api/auth/me")).json();

  const invite = await request.post("/api/settings/team/invites", {
    data: { email, role: "viewer" },
  });
  expect(invite.status()).toBe(201);
  await expect.poll(() => emailLink(email, "invite")).toBeTruthy();
  const link = (await emailLink(email, "invite"))!;
  await page.goto(link);
  await expect(page.getByText("Invite E2E Team")).toBeVisible();
  await page.getByLabel("Full name").fill("Invited Viewer");
  await page.getByLabel(/^Password/).fill("Invite-Only-Fixture-Password");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page).toHaveURL("/");
  const { user: member } = await (
    await page.request.get("/api/auth/me")
  ).json();
  expect(member).toMatchObject({
    workspaceId: signedIn.workspaceId,
    email,
    role: "viewer",
  });
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await expect(page).toHaveURL("/settings/team");
  const team = page.getByRole("main");
  await expect(team.getByText(email, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Pending invitations" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send invite" })).toHaveCount(
    0,
  );

  const accounts = "/api/accounts";
  const settings = "/api/settings/ai";
  const tokens = "/api/settings/tokens";
  const invites = "/api/settings/team/invites";
  const createAccount = { name: "RBAC fixture", tier: "Enterprise" };
  expect((await page.request.get(accounts)).status()).toBe(200);
  expect(
    (await page.request.post(accounts, { data: createAccount })).status(),
  ).toBe(403);
  expect((await page.request.put(settings, { data: {} })).status()).toBe(403);
  expect(
    (await page.request.post(tokens, { data: { name: "Viewer" } })).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(invites, {
        data: { email: "blocked@example.test", role: "viewer" },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: "New account" })).toHaveCount(
    0,
  );
  await page.goto("/integrations");
  await expect(
    page.getByText(/AI, Slack, and MCP settings are read-only/),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI provider" })).toHaveCount(
    0,
  );

  const memberPath = `/api/settings/team/members/${member.id}`;
  expect(
    (await request.patch(memberPath, { data: { role: "member" } })).status(),
  ).toBe(200);
  expect(
    (await page.request.post(accounts, { data: createAccount })).status(),
  ).toBe(201);
  expect((await page.request.put(settings, { data: {} })).status()).toBe(403);
  expect(
    (await page.request.post(tokens, { data: { name: "Member" } })).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(invites, {
        data: { email: "blocked@example.test", role: "viewer" },
      })
    ).status(),
  ).toBe(403);

  expect(
    (await request.patch(memberPath, { data: { role: "admin" } })).status(),
  ).toBe(200);
  expect((await page.request.put(settings, { data: {} })).status()).toBe(200);
  expect(
    (
      await page.request.post(tokens, {
        data: { name: "Admin", scopes: ["read"] },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await page.request.post(invites, {
        data: { email: "from-admin@example.test", role: "viewer" },
      })
    ).status(),
  ).toBe(201);
  expect(
    (
      await page.request.patch(memberPath, { data: { role: "owner" } })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.patch(`/api/settings/team/members/${signedIn.id}`, {
        data: { role: "admin" },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/integrations");
  await expect(
    page.getByRole("heading", { name: "AI provider" }),
  ).toBeVisible();
  await page.goto("/accounts");
  await expect(page.getByRole("button", { name: "New account" })).toBeVisible();

  expect((await request.put(settings, { data: {} })).status()).toBe(200);
  expect(
    (await request.patch(memberPath, { data: { role: "owner" } })).status(),
  ).toBe(200);
  expect(
    (await request.patch(memberPath, { data: { role: "admin" } })).status(),
  ).toBe(200);
  await page.goto(link);
  await expect(
    page.getByText(/This invitation is invalid or has expired/),
  ).toBeVisible();
});

async function continueWithGoogle(page: Page, email: string, name: string) {
  await page.goto("/login");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await page.getByLabel("Google email").fill(email);
  await page.getByLabel("Google name").fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("heading", { name: "Command Center" }),
  ).toBeVisible();
  return (await (await page.request.get("/api/auth/me")).json()).user;
}

test("signs a new Google user up with their own workspace", async ({
  page,
}) => {
  const email = "google-new@example.test";
  const first = await continueWithGoogle(page, email, "Google Newcomer");
  expect(first).toMatchObject({
    email,
    name: "Google Newcomer",
    role: "owner",
    emailVerifiedAt: expect.any(String),
  });
  await page.context().clearCookies();
  const again = await continueWithGoogle(page, email, "Renamed At Google");
  expect(again).toMatchObject({
    id: first.id,
    name: "Google Newcomer",
    workspaceId: first.workspaceId,
  });
});

test("links Google to an existing email account", async ({ page, request }) => {
  const account = {
    ...user,
    email: "google-link@example.test",
    workspaceName: "Google Link E2E",
  };
  expect(
    (await request.post("/api/auth/signup", { data: account })).status(),
  ).toBe(201);
  const verifyLink = async () => {
    const log = await readFile("test-results/hosted-verification.log", "utf8");
    return log
      .split(`[email] To: ${account.email}\n`)[1]
      ?.split("\n")
      .find((line) => line.includes("/verify-email?token="));
  };
  await expect.poll(verifyLink).toBeTruthy();
  const token = new URL((await verifyLink())!).searchParams.get("token");
  expect(
    (
      await request.post("/api/auth/verify-email", { data: { token } })
    ).status(),
  ).toBe(200);
  const login = { email: account.email, password: account.password };
  expect(
    (await request.post("/api/auth/login", { data: login })).status(),
  ).toBe(200);
  const { user: owner } = await (await request.get("/api/auth/me")).json();

  const linked = await continueWithGoogle(page, account.email, "Other Name");
  expect(linked).toMatchObject({
    id: owner.id,
    name: account.name,
    workspaceId: owner.workspaceId,
  });
  expect(
    (await request.post("/api/auth/login", { data: login })).status(),
  ).toBe(200);
});

test("explains a Google sign-in that did not complete", async ({ page }) => {
  await page.goto("/api/auth/google/callback?code=forged&state=forged");
  await expect(page).toHaveURL("/login?error=failed");
  await expect(
    page.getByRole("region", { name: "Sign In to Rigour" }).getByRole("alert"),
  ).toHaveText("Google sign-in didn’t complete. Try again.");
  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
});

test("lists the settings pages an extension module adds", async ({ page }) => {
  await continueWithGoogle(page, "google-nav@example.test", "Nav Owner");
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Billing" }),
  ).toHaveAttribute("href", "/settings/billing");
});

test("sends a domain that requires single sign-on to its provider", async ({
  page,
}) => {
  const signInUrl = "/api/auth/oidc/e2e/start";
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: "Single sign-on is required for this domain.",
        signInUrl,
      },
    }),
  );
  await page.goto("/login");
  await page.getByLabel("Work email").fill("owner@enforced.example.test");
  await page.getByLabel("Password").fill("Local-Playwright-Fixture-Only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const form = page.getByRole("region", { name: "Sign In to Rigour" });
  await expect(form.getByRole("alert")).toHaveText(
    "Single sign-on is required for this domain.",
  );
  await expect(
    form.getByRole("link", { name: "Continue with single sign-on" }),
  ).toHaveAttribute("href", signInUrl);
  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toHaveCount(0);
});
