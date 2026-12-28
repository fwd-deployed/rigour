import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import {
  createActivity,
  deleteActivity,
  InvalidActivity,
  listActivities,
  updateActivity,
} from "./activity-store";
import {
  parseActivityChanges,
  parseActivityCreate,
  parseActivityFilters,
} from "./activity-validation";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}
function error(message: string, status = 400) {
  return json({ error: message }, status);
}

async function authenticated(
  request: NextRequest,
  minRole: WorkspaceRole,
  action: (authorId: string) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, minRole);
    return auth.ok ? await action(auth.user.id) : auth.response;
  } catch (cause) {
    if (cause instanceof InvalidActivity) return error(cause.message);
    return error("Activities are unavailable. Try again shortly.", 503);
  }
}

function validate<T>(parse: () => T) {
  try {
    return parse();
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Invalid activity.");
  }
}

async function readFields<T>(
  request: NextRequest,
  parse: (input: unknown) => T,
) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return error("Expected a JSON request.", 415);
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return error("Invalid JSON.");
  }
  return validate(() => parse(input));
}

export function getActivities(request: NextRequest) {
  return authenticated(request, "viewer", async () => {
    const filters = validate(() =>
      parseActivityFilters(request.nextUrl.searchParams),
    );
    return filters instanceof Response
      ? filters
      : json({ activities: await listActivities(filters) });
  });
}

export function postActivity(request: NextRequest) {
  return authenticated(request, "member", async (authorId) => {
    const fields = await readFields(request, parseActivityCreate);
    if (fields instanceof Response) return fields;
    const activity = await createActivity(fields, authorId);
    return activity
      ? json({ activity }, 201)
      : error("Account not found.", 404);
  });
}

type Context = { params: Promise<{ id: string }> };
function withId(
  request: NextRequest,
  context: Context,
  action: (id: string) => Promise<Response>,
) {
  return authenticated(request, "member", async () => {
    const { id } = await context.params;
    return isUuid(id) ? action(id) : error("Invalid activity ID.");
  });
}

export function patchActivity(request: NextRequest, context: Context) {
  return withId(request, context, async (id) => {
    const fields = await readFields(request, parseActivityChanges);
    if (fields instanceof Response) return fields;
    const activity = await updateActivity(id, fields);
    return activity ? json({ activity }) : error("Activity not found.", 404);
  });
}

export function removeActivity(request: NextRequest, context: Context) {
  return withId(request, context, async (id) =>
    (await deleteActivity(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Activity not found.", 404),
  );
}
