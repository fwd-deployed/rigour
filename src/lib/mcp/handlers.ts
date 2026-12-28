import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { type NextRequest, NextResponse } from "next/server";
import { getDefaultWorkspaceId, withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "../accounts";
import { authenticated } from "../ai/handlers";
import { SESSION_COOKIE } from "../auth";
import { resolveSession } from "../session";
import { createMcpServer } from "./server";
import {
  createApiToken,
  findApiTokenWorkspace,
  revokeApiToken,
  authenticateToken,
} from "./tokens";
import { maxTokenDays, type TokenScope, tokenScopes } from "./scopes";

const headers = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers });
const error = (message: string, status = 400) =>
  json({ error: message }, status);

// A browser sends Origin; refusing other sites blocks DNS rebinding.
function foreignOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  return URL.parse(origin)?.host !== request.headers.get("host");
}

export async function postMcp(request: NextRequest) {
  if (foreignOrigin(request)) return error("Origin not allowed.", 403);
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i);
  try {
    const workspaceId =
      token &&
      ((process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") === "self_hosted"
        ? await getDefaultWorkspaceId()
        : await findApiTokenWorkspace(token[1]));
    const grant =
      token && workspaceId
        ? await withWorkspaceDb(workspaceId, () => authenticateToken(token[1]))
        : undefined;
    if (!grant || !workspaceId)
      return NextResponse.json(
        { error: "Provide a valid Rigour access token." },
        { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } },
      );
    // Stateless: every request stands alone, so any server instance can take it.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await createMcpServer(grant, workspaceId).connect(transport);
    return await transport.handleRequest(request);
  } catch (cause) {
    console.error("MCP unavailable.", cause instanceof Error ? cause.name : "");
    return error("MCP is unavailable. Try again shortly.", 503);
  }
}

const failure = "Access tokens are unavailable. Try again shortly.";
const signedIn = (request: NextRequest) =>
  resolveSession(request.cookies.get(SESSION_COOKIE)?.value);

const validScopes = (value: unknown): value is TokenScope[] =>
  Array.isArray(value) &&
  value.includes("read") &&
  value.every((scope) => tokenScopes.includes(scope));

export function postApiToken(request: NextRequest) {
  return authenticated(request, failure, async (body) => {
    const { name, scopes, expiresInDays } = body;
    const label = typeof name === "string" ? name.trim() : "";
    if (!label || label.length > 80 || label.includes("\0"))
      return error("Name the token in up to 80 characters.");
    if (scopes !== undefined && !validScopes(scopes))
      return error('Scopes must be ["read"] or ["read", "write"].');
    if (
      expiresInDays !== undefined &&
      expiresInDays !== null &&
      !(
        Number.isInteger(expiresInDays) &&
        (expiresInDays as number) >= 1 &&
        (expiresInDays as number) <= maxTokenDays
      )
    )
      return error(`Expiry must be 1 to ${maxTokenDays} whole days.`);
    const user = await signedIn(request);
    const record = await createApiToken(user!.id, label, {
      scopes: scopes && [...new Set(scopes)],
      expiresInDays: expiresInDays as number | null | undefined,
    });
    return json(record, 201);
  });
}

export function deleteApiToken(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return authenticated(request, failure, async () => {
    const { id } = await params;
    const user = await signedIn(request);
    return isUuid(id) && (await revokeApiToken(user!.id, id))
      ? json({ id })
      : error("Token not found.", 404);
  });
}
