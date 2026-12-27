import { randomBytes, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "./accounts";
import { SESSION_COOKIE } from "./auth";
import { saveConnection } from "./integration-store";
import { resolveSession } from "./session";
import { slackApi, SlackError, slackUrl } from "./slack-api";
import {
  handleSlackEvent,
  type SlackEventPayload,
  verifySlackSignature,
} from "./slack-events";
import { syncChannel } from "./slack-ingest";
import {
  createChannelMapping,
  deleteChannelMapping,
  deleteSlackConnection,
  findChannelMapping,
  getSlackConnection,
} from "./slack-store";

export const slackScopes = [
  "channels:history",
  "channels:read",
  "groups:history",
  "groups:read",
  "reactions:read",
  "users:read",
  "users:read.email",
];
const stateCookie = "rigour_slack_state";
const headers = { "Cache-Control": "no-store" };
const maxEventBytes = 1024 * 1024;

export type Defer = (task: () => Promise<void>) => void;

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

function background(defer: Defer, label: string, task: () => Promise<void>) {
  defer(async () => {
    try {
      await task();
    } catch (cause) {
      console.error(
        `Slack ${label} failed.`,
        cause instanceof Error ? cause.message : "",
      );
    }
  });
}

// The events route is public, so stop reading before the signature check can be
// used to exhaust memory.
async function readLimited(request: NextRequest, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function postSlackEvent(request: NextRequest, defer: Defer) {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret) return error("Slack is not configured.", 503);
  const body = await readLimited(request, maxEventBytes);
  if (body === null) return error("Request is too large.", 413);
  if (
    !verifySlackSignature(
      body,
      request.headers.get("x-slack-request-timestamp"),
      request.headers.get("x-slack-signature"),
      secret,
    )
  )
    return error("Invalid signature.", 401);
  let payload: SlackEventPayload;
  try {
    payload = JSON.parse(body);
  } catch {
    return error("Invalid JSON.", 400);
  }
  if (payload?.type === "url_verification")
    return json({ challenge: payload.challenge });
  if (payload?.type === "event_callback")
    background(defer, "event", () => handleSlackEvent(payload));
  return json({ ok: true });
}

async function authenticated(
  request: NextRequest,
  action: () => Promise<Response>,
) {
  try {
    const user = await resolveSession(
      request.cookies.get(SESSION_COOKIE)?.value,
    );
    return user ? await action() : error("Sign in to continue.", 401);
  } catch (cause) {
    if (cause instanceof SlackError)
      return error(`Slack rejected the request (${cause.code}).`, 502);
    return error("Slack setup is unavailable. Try again shortly.", 503);
  }
}

async function readBody(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return error("Expected a JSON request.", 415);
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : error("Invalid fields.", 400);
  } catch {
    return error("Invalid JSON.", 400);
  }
}

type Installation = { team_id: string; scopes?: string[] };

async function saveSlackToken(
  token: string,
  authType: "oauth" | "api_token",
  { team_id, scopes }: Installation,
) {
  await saveConnection({
    provider: "slack",
    externalAccountId: team_id,
    authType,
    accessToken: token,
    scopes,
  });
}

export function postSlackConnection(request: NextRequest) {
  return authenticated(request, async () => {
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!/^xoxb-[\w-]{10,250}$/.test(token))
      return error("Enter a Slack bot token (it starts with xoxb-).", 400);
    const identity = await slackApi<{ team_id: string }>("auth.test", token);
    await saveSlackToken(token, "api_token", identity);
    return json({ ok: true }, 201);
  });
}

type Item = { params: Promise<{ id: string }> };

function withId(
  request: NextRequest,
  context: Item,
  action: (id: string) => Promise<Response>,
) {
  return authenticated(request, async () => {
    const { id } = await context.params;
    return isUuid(id) ? action(id) : error("Invalid ID.", 400);
  });
}

export function deleteConnection(request: NextRequest, context: Item) {
  return withId(request, context, async (id) =>
    (await deleteSlackConnection(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Connection not found.", 404),
  );
}

export function postSlackChannel(request: NextRequest, defer: Defer) {
  return authenticated(request, async () => {
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const { connectionId, accountId, channelId } = body;
    if (
      typeof connectionId !== "string" ||
      !isUuid(connectionId) ||
      typeof accountId !== "string" ||
      !isUuid(accountId) ||
      typeof channelId !== "string" ||
      !/^[CG][A-Z0-9]{2,20}$/.test(channelId)
    )
      return error("Choose a workspace, channel, and account.", 400);
    const connection = await getSlackConnection({ id: connectionId });
    if (!connection) return error("Connection not found.", 404);
    const { channel } = await slackApi<{ channel: { name: string } }>(
      "conversations.info",
      connection.token,
      { channel: channelId },
    );
    const mapping = await createChannelMapping({
      connectionId,
      accountId,
      channelId,
      name: channel.name,
    });
    if (mapping === "account_not_found")
      return error("Account not found.", 404);
    if (mapping === "already_mapped")
      return error("This channel is already mapped. Remove it first.", 409);
    background(defer, "sync", () => syncChannel(mapping.id));
    return json({ id: mapping.id }, 201);
  });
}

export function deleteSlackChannel(request: NextRequest, context: Item) {
  return withId(request, context, async (id) =>
    (await deleteChannelMapping(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Channel mapping not found.", 404),
  );
}

export function postSlackSync(
  request: NextRequest,
  context: Item,
  defer: Defer,
) {
  return withId(request, context, async (id) => {
    if (!(await findChannelMapping({ id })))
      return error("Channel mapping not found.", 404);
    background(defer, "sync", () => syncChannel(id));
    return json({ ok: true }, 202);
  });
}

function appOrigin(request: NextRequest) {
  return new URL(process.env.APP_URL || request.nextUrl.origin).origin;
}

function redirectUri(request: NextRequest) {
  return `${appOrigin(request)}/api/slack/oauth/callback`;
}

function finish(request: NextRequest, result: "connected" | "failed") {
  const response = NextResponse.redirect(
    `${appOrigin(request)}/integrations?slack=${result}`,
  );
  response.cookies.delete(stateCookie);
  return response;
}

export function startSlackOAuth(request: NextRequest) {
  return authenticated(request, async () => {
    const clientId = process.env.SLACK_CLIENT_ID;
    if (!clientId || !process.env.SLACK_CLIENT_SECRET)
      return error("Slack OAuth is not configured.", 503);
    const state = randomBytes(24).toString("base64url");
    const url = new URL(slackUrl("/oauth/v2/authorize"));
    url.search = new URLSearchParams({
      client_id: clientId,
      scope: slackScopes.join(","),
      redirect_uri: redirectUri(request),
      state,
    }).toString();
    const response = NextResponse.redirect(url);
    response.cookies.set(stateCookie, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: appOrigin(request).startsWith("https:"),
      path: "/api/slack/oauth",
      maxAge: 600,
    });
    return response;
  });
}

export function finishSlackOAuth(request: NextRequest) {
  return authenticated(request, async () => {
    const code = request.nextUrl.searchParams.get("code");
    const state = Buffer.from(request.nextUrl.searchParams.get("state") ?? "");
    const expected = Buffer.from(request.cookies.get(stateCookie)?.value ?? "");
    if (
      !code ||
      !expected.length ||
      state.length !== expected.length ||
      !timingSafeEqual(state, expected)
    )
      return finish(request, "failed");
    try {
      const result = await slackApi<{
        access_token: string;
        expires_in?: number;
        scope: string;
        team: { id: string };
      }>("oauth.v2.access", null, {
        client_id: process.env.SLACK_CLIENT_ID ?? "",
        client_secret: process.env.SLACK_CLIENT_SECRET ?? "",
        code,
        redirect_uri: redirectUri(request),
      });
      // Token rotation is not supported; an expiring token would stop working.
      if (result.expires_in) return finish(request, "failed");
      await saveSlackToken(result.access_token, "oauth", {
        team_id: result.team.id,
        scopes: result.scope.split(","),
      });
      return finish(request, "connected");
    } catch {
      return finish(request, "failed");
    }
  });
}
