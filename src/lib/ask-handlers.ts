import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import {
  createAsk,
  deleteAsk,
  getAskStatus,
  InvalidAskUseCase,
  listAsks,
  updateAsk,
} from "./ask-store";
import { parseAskFields, parseAskFilters } from "./ask-validation";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";
import { pushAskStatus } from "./trackers";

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
  action: () => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, minRole);
    if (!auth.ok) return auth.response;
    return await action();
  } catch (cause) {
    if (cause instanceof InvalidAskUseCase)
      return error("Choose a use case that belongs to this account.");
    return error("Asks are unavailable. Try again shortly.", 503);
  }
}

async function readFields(request: NextRequest) {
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
  try {
    return parseAskFields(input);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Invalid ask.");
  }
}

export function getAsks(request: NextRequest) {
  return authenticated(request, "viewer", async () => {
    let filters;
    try {
      filters = parseAskFilters(request.nextUrl.searchParams);
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : "Invalid filters.");
    }
    return json({ asks: await listAsks(filters) });
  });
}

export function postAsk(request: NextRequest) {
  return authenticated(request, "member", async () => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    const { accountId, title, kind, waitingOn, status, priority } = fields;
    if (!accountId || !title || !kind || !waitingOn || !status || !priority)
      return error(
        "Account, title, kind, waiting on, status, and priority are required.",
      );
    const ask = await createAsk({
      accountId,
      title,
      kind,
      waitingOn,
      status,
      priority,
      useCaseId: fields.useCaseId ?? null,
      description: fields.description ?? null,
      externalUrl: fields.externalUrl ?? null,
      tags: fields.tags ?? [],
    });
    return ask ? json({ ask }, 201) : error("Account not found.", 404);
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
    return isUuid(id) ? action(id) : error("Invalid ask ID.");
  });
}

export function patchAsk(
  request: NextRequest,
  context: Context,
  defer: (task: () => Promise<void>) => void,
) {
  return withId(request, context, async (id) => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (fields.accountId !== undefined)
      return error("An ask cannot move to another account.");
    if (!Object.keys(fields).length)
      return error("Provide an ask field to update.");
    const previous = fields.status ? await getAskStatus(id) : undefined;
    const ask = await updateAsk(id, fields);
    if (ask && fields.status && ask.status !== previous && ask.externalUrl) {
      const { externalUrl, status, workspaceId } = ask;
      defer(() => pushAskStatus(externalUrl, status, workspaceId));
    }
    return ask ? json({ ask }) : error("Ask not found.", 404);
  });
}

export function removeAsk(request: NextRequest, context: Context) {
  return withId(request, context, async (id) =>
    (await deleteAsk(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Ask not found.", 404),
  );
}
