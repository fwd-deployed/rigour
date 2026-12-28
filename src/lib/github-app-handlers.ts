import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "./accounts";
import type { SessionUser } from "./auth-store";
import {
  githubApp,
  githubRequest,
  removeInstallation,
  saveInstallation,
} from "./github-app";
import { readJson } from "./integration-adapter";
import { requireWorkspaceRole } from "./rbac";
import { appOrigin } from "./slack-handlers";
import { decryptToken, encryptToken } from "./token-encryption";
import { recordAuditEvent } from "./audit";

const stateCookie = "rigour_github_state";
const stateContext = "github_app_state";
const stateTtlSeconds = 600;
const headers = { "Cache-Control": "no-store" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

async function authenticated(
  request: NextRequest,
  action: (user: SessionUser) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    return auth.ok ? await action(auth.user) : auth.response;
  } catch {
    return error("GitHub setup is unavailable. Try again shortly.", 503);
  }
}

async function installableApp() {
  const app = await githubApp();
  return app?.appSlug && app.clientId && app.clientSecret ? app : null;
}

export function startGitHubInstall(request: NextRequest) {
  return authenticated(request, async (user) => {
    const app = await installableApp();
    if (!app) return error("The GitHub App is not configured.", 503);
    // Encrypted and authenticated, so the callback can trust who started it.
    const state = encryptToken(
      JSON.stringify({
        workspaceId: user.workspaceId,
        userId: user.id,
        expiresAt: Date.now() + stateTtlSeconds * 1000,
      }),
      stateContext,
    );
    const url = new URL(
      `https://github.com/apps/${encodeURIComponent(app.appSlug!)}/installations/new`,
    );
    url.searchParams.set("state", state);
    const response = NextResponse.redirect(url);
    response.cookies.set(stateCookie, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: appOrigin(request).startsWith("https:"),
      path: "/api/github/app",
      maxAge: stateTtlSeconds,
    });
    return response;
  });
}

function isOwnState(request: NextRequest, user: SessionUser) {
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const actual = Buffer.from(state);
  // The cookie ties the flow to the browser that started it.
  const expected = Buffer.from(request.cookies.get(stateCookie)?.value ?? "");
  if (
    !expected.length ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return false;
  try {
    const claims = JSON.parse(decryptToken(state, stateContext));
    return (
      claims.workspaceId === user.workspaceId &&
      claims.userId === user.id &&
      claims.expiresAt > Date.now()
    );
  } catch {
    return false;
  }
}

type Installation = {
  id: number;
  account: { id: number; login: string; type: string };
};

async function findUserInstallation(token: string, installationId: string) {
  for (let page = 1; page <= 10; page++) {
    const { installations }: { installations: Installation[] } = await readJson(
      await githubRequest(
        `/user/installations?per_page=100&page=${page}`,
        token,
      ),
    );
    const match = installations.find(({ id }) => String(id) === installationId);
    if (match || installations.length < 100) return match;
  }
}

// The installation ID in the callback URL can be forged, and the app can mint
// tokens for any installation, so GitHub must confirm that this user owns it.
async function ownsInstallation(
  app: { clientId?: string; clientSecret?: string },
  code: string,
  installationId: string,
) {
  const { access_token: token }: { access_token?: string } = await readJson(
    await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: app.clientId,
        client_secret: app.clientSecret,
        code,
      }),
      signal: AbortSignal.timeout(10_000),
    }),
  );
  if (!token) return false;
  const installation = await findUserInstallation(token, installationId);
  if (!installation) return false;
  const { account } = installation;
  if (account.type === "User") {
    const user = await readJson(await githubRequest("/user", token));
    return user.id === account.id;
  }
  const membership = await githubRequest(
    `/user/memberships/orgs/${encodeURIComponent(account.login)}`,
    token,
  );
  if (!membership.ok) return false;
  const { state, role } = await membership.json();
  return state === "active" && role === "admin";
}

function finish(request: NextRequest, result: "connected" | "failed") {
  const response = NextResponse.redirect(
    `${appOrigin(request)}/integrations?github=${result}`,
  );
  response.cookies.delete({ name: stateCookie, path: "/api/github/app" });
  return response;
}

export function finishGitHubInstall(request: NextRequest) {
  return authenticated(request, async (user) => {
    const params = request.nextUrl.searchParams;
    const code = params.get("code");
    const installationId = params.get("installation_id") ?? "";
    if (!code || !/^\d+$/.test(installationId) || !isOwnState(request, user))
      return finish(request, "failed");
    try {
      const app = await installableApp();
      if (!app || !(await ownsInstallation(app, code, installationId)))
        return finish(request, "failed");
      const id = await saveInstallation(user.workspaceId, installationId);
      await recordAuditEvent({
        action: "integration.connected",
        workspaceId: user.workspaceId,
        actorId: user.id,
        target: id,
        metadata: { provider: "github" },
      });
      return finish(request, "connected");
    } catch (cause) {
      console.error(
        "GitHub App installation failed.",
        cause instanceof Error ? cause.message : "",
      );
      return finish(request, "failed");
    }
  });
}

export function deleteGitHubInstallation(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return authenticated(request, async ({ workspaceId, id: actorId }) => {
    const { id } = await context.params;
    if (!isUuid(id)) return error("Invalid ID.", 400);
    if (!(await withWorkspaceDb(workspaceId, () => removeInstallation(id))))
      return error("Installation not found.", 404);
    await recordAuditEvent({
      action: "integration.disconnected",
      workspaceId,
      actorId,
      target: id,
      metadata: { provider: "github" },
    });
    return new NextResponse(null, { status: 204, headers });
  });
}
