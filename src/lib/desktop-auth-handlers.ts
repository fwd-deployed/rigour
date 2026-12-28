import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "./audit";
import { SESSION_COOKIE, SESSION_TTL } from "./auth";
import { cookieOptions, jsonFields, publicUrl } from "./auth-handlers";
import {
  exchangeDesktopAuthCode,
  issueDesktopAuthCode,
  isValidCodeChallenge,
  isValidCodeVerifier,
  isValidDesktopState,
} from "./desktop-auth-store";
import { resolveSession } from "./session";

export const DESKTOP_FLOW_COOKIE = "rigour_desktop_flow";
export const DESKTOP_CALLBACK_URI = "rigour://auth/callback";

const DESKTOP_FLOW_TTL = 10 * 60;

type DesktopFlow = {
  codeChallenge: string;
  state: string;
};

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function redirect(url: URL | string) {
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function parseDesktopFlowCookie(
  value: string | undefined,
): DesktopFlow | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const [codeChallenge, state] = parts;
  if (!isValidCodeChallenge(codeChallenge) || !isValidDesktopState(state))
    return null;
  return { codeChallenge, state };
}

function flowFromQuery(request: NextRequest): DesktopFlow | null | "invalid" {
  const params = request.nextUrl.searchParams;
  const codeChallenge = params.get("code_challenge");
  const method = params.get("code_challenge_method");
  const state = params.get("state");
  if (codeChallenge === null && method === null && state === null) return null;
  if (
    method !== "S256" ||
    !isValidCodeChallenge(codeChallenge) ||
    !isValidDesktopState(state)
  ) {
    return "invalid";
  }
  return { codeChallenge, state };
}

export function desktopCallbackUrl(code: string, state: string) {
  const params = new URLSearchParams({ code, state });
  return `${DESKTOP_CALLBACK_URI}?${params.toString()}`;
}

export async function startDesktopAuth(request: NextRequest) {
  const queryFlow = flowFromQuery(request);
  if (queryFlow === "invalid") {
    return json(
      {
        error:
          "Invalid desktop sign-in request. Provide S256 code_challenge and state.",
      },
      400,
    );
  }

  const flow =
    queryFlow ??
    parseDesktopFlowCookie(request.cookies.get(DESKTOP_FLOW_COOKIE)?.value);

  if (!flow) {
    return json(
      { error: "Missing or expired desktop sign-in parameters." },
      400,
    );
  }

  try {
    const user = await resolveSession(
      request.cookies.get(SESSION_COOKIE)?.value,
    );
    if (!user) {
      const response = redirect(publicUrl(request, "/login"));
      response.cookies.set(
        DESKTOP_FLOW_COOKIE,
        `${flow.codeChallenge}.${flow.state}`,
        cookieOptions(request, DESKTOP_FLOW_TTL),
      );
      return response;
    }

    const code = await issueDesktopAuthCode(
      user.id,
      user.workspaceId,
      flow.codeChallenge,
    );
    const response = redirect(desktopCallbackUrl(code, flow.state));
    response.cookies.set(DESKTOP_FLOW_COOKIE, "", cookieOptions(request, 0));
    return response;
  } catch {
    return json(
      {
        error:
          "Desktop sign-in is unavailable. Check the workspace configuration.",
      },
      503,
    );
  }
}

export async function exchangeDesktopAuth(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;

  const code = typeof fields.code === "string" ? fields.code : "";
  const codeVerifier =
    typeof fields.code_verifier === "string"
      ? fields.code_verifier
      : typeof fields.codeVerifier === "string"
        ? fields.codeVerifier
        : "";

  if (!code || !isValidCodeVerifier(codeVerifier)) {
    return json(
      { error: "Enter a valid authorization code and PKCE code verifier." },
      400,
    );
  }

  try {
    const result = await exchangeDesktopAuthCode(code, codeVerifier);
    if (!result) {
      await recordAuditEvent({
        action: "auth.login_failed",
        metadata: { provider: "desktop" },
      });
      return json(
        { error: "Desktop sign-in expired or was invalid. Try again." },
        401,
      );
    }
    await recordAuditEvent({
      action: "auth.login",
      workspaceId: result.workspaceId,
      actorId: result.user.id,
      metadata: { provider: "desktop" },
    });
    const response = json({ user: result.user }, 200);
    response.cookies.set(
      SESSION_COOKIE,
      result.token,
      cookieOptions(request, SESSION_TTL),
    );
    return response;
  } catch {
    return json(
      {
        error:
          "Desktop sign-in is unavailable. Check the workspace configuration.",
      },
      503,
    );
  }
}
