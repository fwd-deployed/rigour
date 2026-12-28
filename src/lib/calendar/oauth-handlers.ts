import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { publicUrl } from "../auth-handlers";
import type { SessionUser } from "../auth-store";
import { requireWorkspaceRole } from "../rbac";
import {
  decryptToken,
  encryptToken,
  hasTokenEncryptionConfig,
} from "../token-encryption";
import { connectCalendar } from "./connections";
import { recordAuditEvent } from "../audit";
import {
  calendarOAuthConfig,
  calendarScope,
  requestCalendarToken,
  resolveGoogleCalendarId,
} from "./google-oauth";
import { clearCalendarEvents } from "./store";

const cookie = "rigour_calendar_state";
const context = "google_calendar_oauth_state";
const path = "/api/calendar/oauth";
const ttl = 600;
const headers = { "Cache-Control": "no-store" };

function callbackUrl(request: NextRequest) {
  return publicUrl(request, `${path}/callback`).href;
}

function matchesState(request: NextRequest, user: SessionUser) {
  const expected = Buffer.from(request.cookies.get(cookie)?.value ?? "");
  const supplied = Buffer.from(request.nextUrl.searchParams.get("state") ?? "");
  if (
    !expected.length ||
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  )
    return false;
  try {
    const claims = JSON.parse(decryptToken(supplied.toString(), context));
    return (
      claims.workspaceId === user.workspaceId &&
      claims.userId === user.id &&
      claims.expiresAt > Date.now()
    );
  } catch {
    return false;
  }
}

export async function startCalendarOAuth(request: NextRequest) {
  const auth = await requireWorkspaceRole(request, "admin");
  if (!auth.ok) return auth.response;
  const app = await calendarOAuthConfig();
  if (
    !app ||
    !hasTokenEncryptionConfig() ||
    process.env.RIGOUR_USE_MOCKS === "true"
  )
    return NextResponse.json(
      { error: "Google Calendar OAuth is not configured." },
      { status: 503, headers },
    );

  const state = encryptToken(
    JSON.stringify({
      workspaceId: auth.user.workspaceId,
      userId: auth.user.id,
      expiresAt: Date.now() + ttl * 1000,
    }),
    context,
  );
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: app.client_id,
    redirect_uri: callbackUrl(request),
    response_type: "code",
    scope: calendarScope,
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  const response = NextResponse.redirect(url, { headers });
  response.cookies.set(cookie, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: callbackUrl(request).startsWith("https:"),
    path,
    maxAge: ttl,
  });
  return response;
}

export async function finishCalendarOAuth(request: NextRequest) {
  const auth = await requireWorkspaceRole(request, "admin");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const finish = (result: "connected" | "failed") => {
    const response = NextResponse.redirect(
      publicUrl(request, `/integrations?calendar=${result}`),
      { headers },
    );
    response.cookies.set(cookie, "", { path, maxAge: 0 });
    return response;
  };
  const code = request.nextUrl.searchParams.get("code");
  if (
    !code ||
    request.nextUrl.searchParams.has("error") ||
    !matchesState(request, user) ||
    process.env.RIGOUR_USE_MOCKS === "true"
  )
    return finish("failed");
  try {
    const app = await calendarOAuthConfig();
    if (!app) return finish("failed");
    const token = await requestCalendarToken(app, {
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(request),
    });
    if (!token.refreshToken || !token.scopes.includes(calendarScope))
      return finish("failed");
    const calendarId = await resolveGoogleCalendarId(
      process.env.GOOGLE_CALENDAR_ID || "primary",
      token.accessToken,
    );
    await withWorkspaceDb(user.workspaceId, async (db) => {
      const id = await connectCalendar(db, calendarId, token);
      await clearCalendarEvents(user.workspaceId, null);
      await recordAuditEvent({
        action: "integration.connected",
        workspaceId: user.workspaceId,
        actorId: user.id,
        target: id,
        metadata: { provider: "google_calendar" },
      });
    });
    return finish("connected");
  } catch {
    return finish("failed");
  }
}
