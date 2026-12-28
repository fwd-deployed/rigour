import { type NextRequest, NextResponse } from "next/server";
import {
  archiveAccount,
  createAccount,
  getAccount,
  listAccounts,
  updateAccount,
} from "./account-store";
import { isUuid, type AccountFields } from "./accounts";
import { parseAccountFields, parseAccountFilters } from "./account-validation";
import type { WorkspaceUser } from "./auth-store";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";

function json(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

function failure(cause: unknown) {
  const databaseError =
    cause instanceof Error && cause.cause ? cause.cause : cause;
  const code =
    databaseError &&
    typeof databaseError === "object" &&
    "code" in databaseError
      ? databaseError.code
      : null;
  if (code === "23505") return error("This domain is already in use.", 409);
  if (code === "23503") return error("Choose an existing FDE owner.", 400);
  return error("Accounts are unavailable. Try again shortly.", 503);
}

async function authenticated(
  request: NextRequest,
  minRole: WorkspaceRole,
  action: (user: WorkspaceUser) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, minRole);
    return auth.ok ? await action(auth.user) : auth.response;
  } catch (cause) {
    return failure(cause);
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
    return error("Invalid JSON.", 400);
  }
  try {
    return parseAccountFields(body);
  } catch (cause) {
    return error(
      cause instanceof Error ? cause.message : "Invalid fields.",
      400,
    );
  }
}

export function getAccounts(request: NextRequest) {
  return authenticated(request, "viewer", async () => {
    let filters;
    try {
      filters = parseAccountFilters(request.nextUrl.searchParams);
    } catch (cause) {
      return error(
        cause instanceof Error ? cause.message : "Invalid filters.",
        400,
      );
    }
    return json({ accounts: await listAccounts(filters) });
  });
}

export function postAccount(request: NextRequest) {
  return authenticated(request, "member", async (user) => {
    const fields = await readFields(request);
    if (fields instanceof Response) return fields;
    if (!fields.name || !fields.tier)
      return error("Name and tier are required.", 400);
    const account = await createAccount({
      name: fields.name,
      tier: fields.tier,
      health: fields.health ?? "Green",
      fdeOwnerId: fields.fdeOwnerId ?? user.id,
      domain: fields.domain ?? null,
      industry: fields.industry ?? null,
      arr: fields.arr ?? null,
      partnerOwner: fields.partnerOwner ?? null,
      slackChannelUrl: fields.slackChannelUrl ?? null,
      docsUrl: fields.docsUrl ?? null,
      environmentNotes: fields.environmentNotes ?? null,
    });
    return account
      ? json({ account }, 201)
      : error("Account is unavailable.", 409);
  });
}

type Context = { params: Promise<{ id: string }> };

function withAccountId(
  request: NextRequest,
  context: Context,
  minRole: WorkspaceRole,
  action: (id: string) => Promise<Response>,
) {
  return authenticated(request, minRole, async () => {
    const { id } = await context.params;
    return isUuid(id) ? action(id) : error("Invalid account ID.", 400);
  });
}

const notFound = () => error("Account not found.", 404);

export function getAccountById(request: NextRequest, context: Context) {
  return withAccountId(request, context, "viewer", async (id) => {
    const account = await getAccount(id);
    return account ? json({ account }) : notFound();
  });
}

export function patchAccount(request: NextRequest, context: Context) {
  return withAccountId(request, context, "member", async (id) => {
    const fields: Partial<AccountFields> | Response = await readFields(request);
    if (fields instanceof Response) return fields;
    if (Object.keys(fields).length === 0)
      return error("Provide an account field to update.", 400);
    const account = await updateAccount(id, fields);
    return account ? json({ account }) : notFound();
  });
}

export function deleteAccount(request: NextRequest, context: Context) {
  return withAccountId(request, context, "member", async (id) => {
    if (!(await archiveAccount(id))) return notFound();
    return new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  });
}
