import { getExtensions } from "../extensions/registry";
import { readJson } from "../integration-adapter";

export const calendarScope =
  "https://www.googleapis.com/auth/calendar.readonly";

export async function calendarOAuthConfig() {
  const app = await getExtensions().oauth.getConfig("google_calendar");
  if (app?.clientId && app.clientSecret)
    return { client_id: app.clientId, client_secret: app.clientSecret };
}

export async function requestCalendarToken(
  app: NonNullable<Awaited<ReturnType<typeof calendarOAuthConfig>>>,
  grant:
    | { grant_type: "authorization_code"; code: string; redirect_uri: string }
    | { grant_type: "refresh_token"; refresh_token: string },
) {
  const result: {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
    scope?: unknown;
  } | null = await readJson(
    await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ ...app, ...grant }),
      signal: AbortSignal.timeout(10_000),
    }),
  );
  if (
    typeof result?.access_token !== "string" ||
    !result.access_token ||
    typeof result.expires_in !== "number" ||
    !Number.isFinite(result.expires_in) ||
    result.expires_in <= 0
  )
    throw new Error("Google returned incomplete Calendar credentials.");
  return {
    accessToken: result.access_token,
    refreshToken:
      typeof result.refresh_token === "string" && result.refresh_token
        ? result.refresh_token
        : undefined,
    expiresAt: new Date(Date.now() + result.expires_in * 1000),
    scopes: typeof result.scope === "string" ? result.scope.split(/\s+/) : [],
  };
}

export async function resolveGoogleCalendarId(id: string, token: string) {
  const calendar: { id?: unknown } | null = await readJson(
    await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      },
    ),
  );
  if (typeof calendar?.id !== "string" || !calendar.id)
    throw new Error("Google did not return a calendar ID.");
  return calendar.id;
}
