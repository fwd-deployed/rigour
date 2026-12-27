import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "../auth";
import { resolveSession } from "../session";
import { activeCalls } from "./active";
import { clearCalendarEvents, syncCalendar } from "./store";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

async function authenticated(
  request: NextRequest,
  action: () => Promise<Response>,
) {
  try {
    if (!(await resolveSession(request.cookies.get(SESSION_COOKIE)?.value)))
      return json({ error: "Sign in to continue." }, 401);
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "Expected a JSON request." }, 415);
    return await action();
  } catch (cause) {
    console.error(
      "Calendar request failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Calendar sync failed. Try again shortly." }, 503);
  }
}

export function postCalendarSync(request: NextRequest) {
  return authenticated(request, async () => json(await syncCalendar()));
}

export function deleteCalendarSync(request: NextRequest) {
  return authenticated(request, async () => {
    await clearCalendarEvents();
    return new NextResponse(null, { status: 204, headers });
  });
}

export async function getActiveCalls(request: NextRequest) {
  try {
    const user = await resolveSession(
      request.cookies.get(SESSION_COOKIE)?.value,
    );
    if (!user) return json({ error: "Sign in to continue." }, 401);
    return json({ calls: await activeCalls(user.email) });
  } catch (cause) {
    console.error(
      "Active call lookup failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Could not look up the current call." }, 503);
  }
}
