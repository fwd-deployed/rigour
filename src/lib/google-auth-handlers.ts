import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "./audit";
import { createOpaqueToken, SESSION_COOKIE, SESSION_TTL } from "./auth";
import { cookieOptions, publicUrl } from "./auth-handlers";
import {
  DESKTOP_FLOW_COOKIE,
  parseDesktopFlowCookie,
} from "./desktop-auth-handlers";
import type { GoogleSignInError } from "./google-auth-errors";
import { signInWithGoogle } from "./google-auth-store";
import {
  authorizationUrl,
  exchangeCode,
  googleSignInConfig,
} from "./google-oidc";
import { resolveSession } from "./session";

const GOOGLE_FLOW_COOKIE = "rigour_google_flow";

const redirectUri = (request: NextRequest) =>
  publicUrl(request, "/api/auth/google/callback").href;

function flowCookie(request: NextRequest, maxAge: number) {
  return { ...cookieOptions(request, maxAge), path: "/api/auth/google" };
}

function redirect(url: URL | string) {
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function failure(request: NextRequest, code: GoogleSignInError) {
  const url = publicUrl(request, "/login");
  url.searchParams.set("error", code);
  const response = redirect(url);
  response.cookies.set(GOOGLE_FLOW_COOKIE, "", flowCookie(request, 0));
  return response;
}

export async function startGoogleSignIn(request: NextRequest) {
  try {
    const config = await googleSignInConfig();
    if (!config) return failure(request, "unavailable");
    const flow = {
      state: createOpaqueToken(),
      nonce: createOpaqueToken(),
      verifier: createOpaqueToken(),
    };
    const callback = redirectUri(request);
    // The flow cookie must be set on the host that Google returns to. The marker
    // stops a loop behind a proxy that rewrites Host.
    const host = request.headers.get("host")?.toLowerCase();
    if (
      host &&
      host !== new URL(callback).host &&
      !request.nextUrl.searchParams.has("canonical")
    ) {
      const start = publicUrl(request, "/api/auth/google/start");
      start.searchParams.set("canonical", "1");
      return redirect(start);
    }
    const response = redirect(authorizationUrl(config, callback, flow));
    response.cookies.set(
      GOOGLE_FLOW_COOKIE,
      [flow.state, flow.nonce, flow.verifier].join("."),
      flowCookie(request, 10 * 60),
    );
    return response;
  } catch {
    return failure(request, "unavailable");
  }
}

export async function googleCallback(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const [state, nonce, verifier] =
    request.cookies.get(GOOGLE_FLOW_COOKIE)?.value.split(".") ?? [];
  if (!state || !nonce || !verifier || params.get("state") !== state)
    return failure(request, "failed");
  if (params.get("error") === "access_denied")
    return failure(request, "cancelled");
  const code = params.get("code");
  if (!code) return failure(request, "failed");

  try {
    const config = await googleSignInConfig();
    if (!config) return failure(request, "unavailable");
    const profile = await exchangeCode(config, redirectUri(request), code, {
      state,
      nonce,
      verifier,
    });
    const result = await signInWithGoogle(profile);
    if ("error" in result) {
      await recordAuditEvent({
        action: "auth.login_failed",
        metadata: { provider: "google" },
      });
      return failure(request, result.error);
    }
    const session = await resolveSession(result.token);
    await recordAuditEvent({
      action: "auth.login",
      workspaceId: session?.workspaceId,
      actorId: session?.id,
      metadata: { provider: "google" },
    });
    const desktopFlow = parseDesktopFlowCookie(
      request.cookies.get(DESKTOP_FLOW_COOKIE)?.value,
    );
    const response = redirect(
      publicUrl(request, desktopFlow ? "/api/auth/desktop/start" : "/"),
    );
    response.cookies.set(
      SESSION_COOKIE,
      result.token,
      cookieOptions(request, SESSION_TTL),
    );
    response.cookies.set(GOOGLE_FLOW_COOKIE, "", flowCookie(request, 0));
    return response;
  } catch (error) {
    console.error(
      "Google sign-in failed.",
      error instanceof Error ? error.name : "",
    );
    return failure(request, "failed");
  }
}
