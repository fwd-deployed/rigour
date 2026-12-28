import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { hasPendingCalendarSync, lockCalendarQueue } from "../job-store";
import { requireWorkspaceRole } from "../rbac";
import { activeCalls } from "./active";
import { clearCalendarEvents, syncCalendar } from "./store";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

async function authenticated(
  request: NextRequest,
  action: (workspaceId: string) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, "member");
    if (!auth.ok) return auth.response;
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "Expected a JSON request." }, 415);
    return await action(auth.user.workspaceId);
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
  return authenticated(request, (workspaceId) =>
    withWorkspaceDb(workspaceId, async (db) => {
      await lockCalendarQueue(db);
      if (await hasPendingCalendarSync(db))
        return json(
          {
            error:
              "Wait for the calendar sync to finish before removing events.",
          },
          409,
        );
      await clearCalendarEvents();
      return new NextResponse(null, { status: 204, headers });
    }),
  );
}

export async function getActiveCalls(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "viewer");
    if (!auth.ok) return auth.response;
    return json({ calls: await activeCalls(auth.user.email) });
  } catch (cause) {
    console.error(
      "Active call lookup failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Could not look up the current call." }, 503);
  }
}
