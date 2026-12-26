import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import { SESSION_COOKIE } from "./auth";
import {
  createDeployment,
  deleteDeployment,
  getDeployment,
  InvalidDeploymentAccount,
  listDeployments,
  updateDeployment,
} from "./deployment-store";
import {
  parseDeploymentFields,
  parseDeploymentFilters,
} from "./deployment-validation";
import { resolveSession } from "./session";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function error(message: string, status = 400) {
  return json({ error: message }, status);
}

const notFound = () => error("Deployment not found.", 404);

async function authenticated(
  request: NextRequest,
  action: () => Promise<Response>,
) {
  try {
    if (!(await resolveSession(request.cookies.get(SESSION_COOKIE)?.value))) {
      return error("Sign in to continue.", 401);
    }
    return await action();
  } catch (cause) {
    if (cause instanceof InvalidDeploymentAccount)
      return error("Choose an active account.");
    const underlying = cause instanceof Error ? (cause.cause ?? cause) : cause;
    if (
      underlying &&
      typeof underlying === "object" &&
      "code" in underlying &&
      underlying.code === "23503"
    ) {
      return error("Choose an existing FDE owner.");
    }
    return error("Deployments are unavailable. Try again shortly.", 503);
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
    return parseDeploymentFields(body);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Invalid fields.");
  }
}

export function getDeployments(request: NextRequest) {
  return authenticated(request, async () => {
    let filters;
    try {
      filters = parseDeploymentFilters(request.nextUrl.searchParams);
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : "Invalid filters.");
    }
    return json({ deployments: await listDeployments(filters) });
  });
}

export function postDeployment(request: NextRequest) {
  return authenticated(request, async () => {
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
    const deployment = await createDeployment({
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
    return deployment ? json({ deployment }, 201) : notFound();
  });
}

type Context = { params: Promise<{ id: string }> };

function byId(
  request: NextRequest,
  context: Context,
  action: (id: string) => Promise<Response>,
) {
  return authenticated(request, async () => {
    const { id } = await context.params;
    return isUuid(id) ? action(id) : error("Invalid deployment ID.");
  });
}

export function getDeploymentById(request: NextRequest, context: Context) {
  return byId(request, context, async (id) => {
    const deployment = await getDeployment(id);
    return deployment ? json({ deployment }) : notFound();
  });
}

export function patchDeployment(request: NextRequest, context: Context) {
  return byId(request, context, async (id) => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (!Object.keys(fields).length)
      return error("Provide a deployment field to update.");
    const deployment = await updateDeployment(id, fields);
    return deployment ? json({ deployment }) : notFound();
  });
}

export function removeDeployment(request: NextRequest, context: Context) {
  return byId(request, context, async (id) => {
    return (await deleteDeployment(id))
      ? new NextResponse(null, { status: 204, headers })
      : notFound();
  });
}
