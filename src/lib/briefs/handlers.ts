import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "../accounts";
import { requireWorkspaceRole } from "../rbac";
import { preCallBrief, triageBrief } from "./content";
import { sendBrief } from "./deliver";

const json = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

/** Sends a brief on demand, only to the signed-in user. */
export async function postBrief(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "viewer");
    if (!auth.ok) return auth.response;
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "Expected a JSON request." }, 415);
    const body = (await request.json().catch(() => null)) as {
      eventId?: unknown;
    } | null;
    const { eventId } = body ?? {};
    if (
      !body ||
      (eventId !== undefined &&
        (typeof eventId !== "string" || !isUuid(eventId)))
    )
      return json({ error: "Invalid fields." }, 400);
    const brief = eventId ? await preCallBrief(eventId) : await triageBrief();
    if (!brief) return json({ error: "This call was not found." }, 404);
    return (await sendBrief(brief, auth.user.email))
      ? json({ ok: true })
      : json(
          {
            error: "No connected Slack workspace has a member with your email.",
          },
          409,
        );
  } catch (cause) {
    console.error(
      "Brief delivery failed.",
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "The brief could not be sent." }, 503);
  }
}
