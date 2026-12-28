import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import {
  createDeployment,
  deleteDeployment,
  getDeployment,
  InvalidDeploymentAccount,
  listDeployments,
  listDeploymentUseCases,
  updateDeployment,
} from "./deployment-store";
import {
  parseDeploymentFields,
  parseDeploymentFilters,
} from "./deployment-validation";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";

const headers = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers });
const error = (message: string, status = 400) =>
  json({ error: message }, status);
const notFound = () => error("Deployment not found.", 404);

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
    if (cause instanceof InvalidDeploymentAccount)
      return error("Choose an active account.");
    return error("Deployments are unavailable. Try again shortly.", 503);
  }
}

async function readFields(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return error("Expected a JSON request.", 415);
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
  return authenticated(request, "viewer", async () => {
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
  return authenticated(request, "member", async () => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    const {
      name,
      accountId,
      deploymentType,
      environment,
      status,
      cloudProvider,
    } = fields;
    if (
      !name ||
      !accountId ||
      !deploymentType ||
      !environment ||
      !status ||
      !cloudProvider
    )
      return error(
        "Name, account, deployment type, environment, status, and cloud provider are required.",
      );
    const deployment = await createDeployment({
      ...fields,
      name,
      accountId,
      deploymentType,
      environment,
      status,
      cloudProvider,
    });
    return deployment ? json({ deployment }, 201) : notFound();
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
    return isUuid(id) ? action(id) : error("Invalid deployment ID.");
  });
}

export function getDeploymentById(request: NextRequest, context: Context) {
  return byId(request, context, "viewer", async (id) => {
    const deployment = await getDeployment(id);
    if (!deployment) return notFound();
    return json({
      deployment,
      useCases: await listDeploymentUseCases(id, deployment.accountId),
    });
  });
}

export function patchDeployment(request: NextRequest, context: Context) {
  return byId(request, context, "member", async (id) => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (fields.accountId)
      return error("A deployment cannot be moved to a different account.");
    if (!Object.keys(fields).length)
      return error("Provide a deployment field to update.");
    const deployment = await updateDeployment(id, fields);
    return deployment ? json({ deployment }) : notFound();
  });
}

export function removeDeployment(request: NextRequest, context: Context) {
  return byId(request, context, "member", async (id) =>
    (await deleteDeployment(id))
      ? new NextResponse(null, { status: 204, headers })
      : notFound(),
  );
}
