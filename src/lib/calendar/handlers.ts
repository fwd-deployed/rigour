import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "../accounts";
import { recordAuditEvent } from "../audit";
import { hasPendingCalendarSync, lockCalendarQueue } from "../job-store";
import { requireWorkspaceRole } from "../rbac";
import { activeCalls } from "./active";
import { calendarSyncTarget, disconnectCalendar } from "./connections";
import { clearCalendarEvents, syncCalendar } from "./store";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

async function authenticated(
  request: NextRequest,
  action: (workspaceId: string, actorId: string) => Promise<Response>,
  role: "member" | "admin" = "member",
) {
  try {
    const auth = await requireWorkspaceRole(request, role);
    if (!auth.ok) return auth.response;
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "Expected a JSON request." }, 415);
    return await action(auth.user.workspaceId, auth.user.id);
  } catch (cause) {
    console.error(
      "Calendar request failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Calendar sync failed. Try again shortly." }, 503);
  }
}

export function postCalendarSync(request: NextRequest) {
  return authenticated(request, async (workspaceId) => {
    const id = await withWorkspaceDb(workspaceId, calendarSyncTarget);
    if (id === undefined)
      return json({ error: "Connect Google Calendar first." }, 409);
    return json(await syncCalendar(workspaceId, id));
  });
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
      const id = await calendarSyncTarget(db);
      if (id !== undefined) await clearCalendarEvents(workspaceId, id);
      return new NextResponse(null, { status: 204, headers });
    }),
  );
}

export function deleteCalendarConnection(request: NextRequest, id: string) {
  return authenticated(
    request,
    (workspaceId, actorId) =>
      withWorkspaceDb(workspaceId, async (db) => {
        if (!isUuid(id))
          return json({ error: "Calendar connection not found." }, 404);
        const result = await disconnectCalendar(db, id);
        if (result.rowCount)
          await recordAuditEvent({
            action: "integration.disconnected",
            workspaceId,
            actorId,
            target: id,
            metadata: { provider: "google_calendar" },
          });
        return result.rowCount
          ? new NextResponse(null, { status: 204, headers })
          : json({ error: "Calendar connection not found." }, 404);
      }),
    "admin",
  );
}

export async function getActiveCalls(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "viewer");
    if (!auth.ok) return auth.response;
    return json({
      calls: await withWorkspaceDb(auth.user.workspaceId, () =>
        activeCalls(auth.user.email),
      ),
    });
  } catch (cause) {
    console.error(
      "Active call lookup failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Could not look up the current call." }, 503);
  }
}
