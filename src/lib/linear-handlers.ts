import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "./accounts";
import type { SessionUser } from "./auth-store";
import { getExtensions } from "./extensions/registry";
import { readJson } from "./integration-adapter";
import { saveConnection } from "./integration-store";
import { exchangeLinearToken, linearApiUrl } from "./linear-api";
import { deleteLinearConnection } from "./linear-store";
import { recordAuditEvent } from "./audit";
import { requireWorkspaceRole } from "./rbac";
import { decryptToken, encryptToken } from "./token-encryption";

const stateCookie = "rigour_linear_state";
const stateContext = "linear_oauth_state";
const stateTtlSeconds = 600;
const oauthPath = "/api/linear/oauth";
const scopes = ["read", "write"];
const headers = { "Cache-Control": "no-store" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

function appOrigin(request: NextRequest) {
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  const host = request.headers.get("host");
  if (!host) return request.nextUrl.origin;
  const protocol =
    request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
    request.nextUrl.protocol.slice(0, -1);
  return new URL(`${protocol}://${host}`).origin;
}

function cookieOptions(request: NextRequest) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: appOrigin(request).startsWith("https:"),
    path: oauthPath,
  };
}

function finish(request: NextRequest, result: "connected" | "error") {
  const response = NextResponse.redirect(
    `${appOrigin(request)}/integrations?linear=${result}`,
    { headers },
  );
  response.cookies.set(stateCookie, "", {
    ...cookieOptions(request),
    maxAge: 0,
  });
  return response;
}

function isOwnState(request: NextRequest, user: SessionUser) {
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const actual = Buffer.from(state);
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

export async function startLinearOAuth(request: NextRequest) {
  const auth = await requireWorkspaceRole(request, "admin");
  if (!auth.ok) return auth.response;
  try {
    const app = await getExtensions().oauth.getConfig("linear");
    if (!app?.clientId || !app.clientSecret)
      return error("Linear OAuth is not configured.", 503);
    const state = encryptToken(
      JSON.stringify({
        workspaceId: auth.user.workspaceId,
        userId: auth.user.id,
        expiresAt: Date.now() + stateTtlSeconds * 1000,
      }),
      stateContext,
    );
    const url = new URL(
      process.env.LINEAR_OAUTH_AUTHORIZE_URL ||
        "https://linear.app/oauth/authorize",
    );
    url.search = new URLSearchParams({
      client_id: app.clientId,
      redirect_uri: `${appOrigin(request)}${oauthPath}/callback`,
      response_type: "code",
      scope: scopes.join(","),
      state,
    }).toString();
    const response = NextResponse.redirect(url, { headers });
    response.cookies.set(stateCookie, state, {
      ...cookieOptions(request),
      maxAge: stateTtlSeconds,
    });
    return response;
  } catch {
    return error("Linear setup is unavailable. Try again shortly.", 503);
  }
}

export async function completeLinearOAuth(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    if (!auth.ok) {
      auth.response.cookies.set(stateCookie, "", {
        ...cookieOptions(request),
        maxAge: 0,
      });
      return auth.response;
    }
    const code = request.nextUrl.searchParams.get("code");
    if (!code || !isOwnState(request, auth.user))
      return finish(request, "error");
    const app = await getExtensions().oauth.getConfig("linear");
    if (!app?.clientId || !app.clientSecret) return finish(request, "error");
    const result = await exchangeLinearToken({
      grant_type: "authorization_code",
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      redirect_uri: `${appOrigin(request)}${oauthPath}/callback`,
    });
    if (result.expires_in && !result.refresh_token)
      return finish(request, "error");
    const identity = await readJson(
      await fetch(linearApiUrl("/graphql"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${result.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: "{ viewer { organization { id name urlKey } } }",
        }),
        signal: AbortSignal.timeout(10_000),
      }),
    );
    const org = identity?.data?.viewer?.organization;
    if (identity?.errors?.length || typeof org?.id !== "string" || !org.id)
      return finish(request, "error");
    const grantedScopes =
      typeof result.scope === "string"
        ? result.scope.split(/[ ,]+/).filter(Boolean)
        : result.scope;
    const id = await withWorkspaceDb(auth.user.workspaceId, () =>
      saveConnection({
        provider: "linear",
        externalAccountId: org.id,
        authType: "oauth",
        accessToken: result.access_token,
        refreshToken: result.refresh_token ?? null,
        tokenExpiresAt: result.expires_in
          ? new Date(Date.now() + result.expires_in * 1000)
          : null,
        scopes: grantedScopes ?? scopes,
      }),
    );
    await recordAuditEvent({
      action: "integration.connected",
      workspaceId: auth.user.workspaceId,
      actorId: auth.user.id,
      target: id,
      metadata: { provider: "linear" },
    });
    return finish(request, "connected");
  } catch {
    return finish(request, "error");
  }
}

export async function disconnectLinear(request: NextRequest, id: string) {
  const auth = await requireWorkspaceRole(request, "admin");
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return error("Invalid ID.", 400);
  try {
    const removed = await withWorkspaceDb(auth.user.workspaceId, () =>
      deleteLinearConnection(id),
    );
    if (removed)
      await recordAuditEvent({
        action: "integration.disconnected",
        workspaceId: auth.user.workspaceId,
        actorId: auth.user.id,
        target: id,
        metadata: { provider: "linear" },
      });
    return removed
      ? new NextResponse(null, { status: 204, headers })
      : error("Connection not found.", 404);
  } catch {
    return error("Linear setup is unavailable. Try again shortly.", 503);
  }
}
