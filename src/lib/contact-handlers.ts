import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import { type ContactStore, withActiveContactAccount } from "./contact-store";
import { parseContactFields } from "./contacts";
import type { WorkspaceRole } from "./auth-store";
import { requireWorkspaceRole } from "./rbac";

const headers = { "Cache-Control": "no-store" };

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

type Collection = { params: Promise<{ id: string }> };
type Item = { params: Promise<{ id: string; contactId: string }> };
type RequestParams = { id: string; contactId?: string };

async function withContactAccount<T extends RequestParams>(
  request: NextRequest,
  context: { params: Promise<T> },
  minRole: WorkspaceRole,
  action: (
    store: ContactStore,
    params: T,
    fields: Awaited<ReturnType<typeof readFields>>,
  ) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, minRole);
    if (!auth.ok) return auth.response;
    const params = await context.params;
    if (!isUuid(params.id)) return error("Invalid account ID.", 400);
    if (params.contactId !== undefined && !isUuid(params.contactId))
      return error("Invalid contact ID.", 400);
    const fields =
      request.method === "POST" || request.method === "PATCH"
        ? await readFields(request)
        : {};
    return (
      (await withActiveContactAccount(params.id, (store) =>
        action(store, params, fields),
      )) ?? error("Account not found.", 404)
    );
  } catch {
    return error("Contacts are unavailable. Try again shortly.", 503);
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
    return parseContactFields(body);
  } catch (cause) {
    return error(
      cause instanceof Error ? cause.message : "Invalid fields.",
      400,
    );
  }
}

export function getContacts(request: NextRequest, context: Collection) {
  return withContactAccount(request, context, "viewer", async (store) =>
    json({ contacts: await store.list() }),
  );
}

export function postContact(request: NextRequest, context: Collection) {
  return withContactAccount(
    request,
    context,
    "member",
    async (store, _params, fields) => {
      if (fields instanceof Response) return fields;
      if (!fields.name || !fields.persona)
        return error("Name and persona are required.", 400);
      const contact = await store.create({
        name: fields.name,
        persona: fields.persona,
        email: fields.email ?? null,
        roleTitle: fields.roleTitle ?? null,
        commsChannel: fields.commsChannel ?? null,
      });
      return json({ contact }, 201);
    },
  );
}

export function patchContact(request: NextRequest, context: Item) {
  return withContactAccount(
    request,
    context,
    "member",
    async (store, { contactId }, fields) => {
      if (fields instanceof Response) return fields;
      if (!Object.keys(fields).length)
        return error("Provide a contact field to update.", 400);
      const contact = await store.update(contactId, fields);
      return contact ? json({ contact }) : error("Contact not found.", 404);
    },
  );
}

export function deleteContact(request: NextRequest, context: Item) {
  return withContactAccount(
    request,
    context,
    "member",
    async (store, { contactId }) => {
      if (!(await store.remove(contactId)))
        return error("Contact not found.", 404);
      return new NextResponse(null, { status: 204, headers });
    },
  );
}
