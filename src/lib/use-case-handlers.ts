import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import {
  createUseCase,
  deleteUseCase,
  getUseCase,
  InvalidUseCaseAccount,
  InvalidUseCaseDeployment,
  listUseCases,
  updateUseCase,
} from "./use-case-store";
import { parseUseCaseFields, parseUseCaseFilters } from "./use-case-validation";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function error(message: string, status = 400) {
  return json({ error: message }, status);
}

const notFound = () => error("Use Case not found.", 404);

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
    if (cause instanceof InvalidUseCaseAccount)
      return error("Choose an active account.");
    if (cause instanceof InvalidUseCaseDeployment)
      return error("Choose a deployment that belongs to this account.");
    const underlying = cause instanceof Error ? (cause.cause ?? cause) : cause;
    if (
      underlying &&
      typeof underlying === "object" &&
      "code" in underlying &&
      underlying.code === "23503"
    ) {
      return error("Choose an existing FDE owner.");
    }
    return error("Use Cases are unavailable. Try again shortly.", 503);
  }
}

async function readFields(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return error("Expected a JSON request.", 415);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON.");
  }
  try {
    return parseUseCaseFields(body);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Invalid fields.");
  }
}

export function getUseCases(request: NextRequest) {
  return authenticated(request, "viewer", async () => {
    let filters;
    try {
      filters = parseUseCaseFilters(request.nextUrl.searchParams);
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : "Invalid filters.");
    }
    return json({ useCases: await listUseCases(filters) });
  });
}

export function postUseCase(request: NextRequest) {
  return authenticated(request, "member", async () => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (
      !fields.title ||
      !fields.stage ||
      !fields.accountId ||
      !fields.fdeOwnerId
    ) {
      return error("Account, title, stage, and FDE owner are required.");
    }
    const useCase = await createUseCase({
      ...fields,
      title: fields.title,
      stage: fields.stage,
      accountId: fields.accountId,
      fdeOwnerId: fields.fdeOwnerId,
      targetGoLiveDate: fields.targetGoLiveDate ?? null,
      successCriteria: fields.successCriteria ?? null,
      promisedIntegrations: fields.promisedIntegrations ?? null,
      complianceNotes: fields.complianceNotes ?? null,
      repoUrl: fields.repoUrl ?? null,
      trackerUrl: fields.trackerUrl ?? null,
    });
    return useCase ? json({ useCase }, 201) : notFound();
  });
}

type Context = { params: Promise<{ id: string }> };

function byId(
  request: NextRequest,
  context: Context,
  minRole: WorkspaceRole,
  action: (id: string) => Promise<Response>,
) {
  return authenticated(request, minRole, async () => {
    const { id } = await context.params;
    return isUuid(id) ? action(id) : error("Invalid use case ID.");
  });
}

export function getUseCaseById(request: NextRequest, context: Context) {
  return byId(request, context, "viewer", async (id) => {
    const useCase = await getUseCase(id);
    return useCase ? json({ useCase }) : notFound();
  });
}

export function patchUseCase(request: NextRequest, context: Context) {
  return byId(request, context, "member", async (id) => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (!Object.keys(fields).length)
      return error("Provide a use case field to update.");
    const useCase = await updateUseCase(id, fields);
    return useCase ? json({ useCase }) : notFound();
  });
}

export function removeUseCase(request: NextRequest, context: Context) {
  return byId(request, context, "member", async (id) => {
    return (await deleteUseCase(id))
      ? new NextResponse(null, { status: 204, headers })
      : notFound();
  });
}
