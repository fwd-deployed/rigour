import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb, type WorkspaceDb } from "@/db/workspaces";
import { isUuid } from "./accounts";
import { saveConnection } from "./integration-store";
import { enqueueJob, recordWebhookDelivery } from "./job-store";
import { readLimited } from "./read-limited";
import { requireWorkspaceRole } from "./rbac";
import { slackApi, SlackError, slackUrl } from "./slack-api";
import {
  slackEventTeam,
  type SlackEventPayload,
  verifySlackSignature,
} from "./slack-events";
import {
  createChannelMapping,
  deleteChannelMapping,
  deleteSlackConnection,
  findChannelMapping,
  findSlackWorkspace,
  getSlackConnection,
} from "./slack-store";

export const slackScopes = [
  "app_mentions:read",
  "channels:history",
  "channels:read",
  "chat:write",
  "groups:history",
  "groups:read",
  "im:history",
  "reactions:read",
  "users:read",
  "users:read.email",
];
const stateCookie = "rigour_slack_state";
const headers = { "Cache-Control": "no-store" };
const maxEventBytes = 1024 * 1024;

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

export async function postSlackEvent(request: NextRequest) {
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
  if (payload?.type === "event_callback" && payload.event) {
    const teamId = slackEventTeam(payload);
    if (typeof teamId !== "string" || !teamId) return json({ ok: true });
    try {
      const workspaceId = await findSlackWorkspace(teamId);
      if (workspaceId) {
        const deliveryId =
          typeof payload.event_id === "string" && payload.event_id
            ? payload.event_id
            : createHash("sha256").update(body).digest("hex");
        await withWorkspaceDb(workspaceId, async (db) => {
          if (await recordWebhookDelivery(db, "slack", deliveryId))
            await enqueueJob(db, {
              kind: "slack_event",
              payload: {
                team_id: teamId,
                authorizations: payload.authorizations,
                event: payload.event,
              },
            });
        });
      }
    } catch {
      return error("Could not queue the Slack event. Try again shortly.", 503);
    }
  }
  return json({ ok: true });
}

async function authenticated(
  request: NextRequest,
  action: (workspaceId: string) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, "admin");
    return auth.ok ? await action(auth.user.workspaceId) : auth.response;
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
  action: (id: string, workspaceId: string) => Promise<Response>,
) {
  return authenticated(request, async (workspaceId) => {
    const { id } = await context.params;
    return isUuid(id) ? action(id, workspaceId) : error("Invalid ID.", 400);
  });
}

function enqueueSlackSync(db: WorkspaceDb, mappingId: string) {
  const key = `slack:${mappingId}`;
  return enqueueJob(db, {
    kind: "slack_sync",
    payload: { mappingId },
    activeKey: key,
    integrationKey: key,
  });
}

export function deleteConnection(request: NextRequest, context: Item) {
  return withId(request, context, async (id) =>
    (await deleteSlackConnection(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Connection not found.", 404),
  );
}

export function postSlackChannel(request: NextRequest) {
  return authenticated(request, async (workspaceId) => {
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
    const connection = await withWorkspaceDb(workspaceId, () =>
      getSlackConnection({ id: connectionId }),
    );
    if (!connection) return error("Connection not found.", 404);
    const { channel } = await slackApi<{ channel: { name: string } }>(
      "conversations.info",
      connection.token,
      { channel: channelId },
    );
    return withWorkspaceDb(workspaceId, async (db) => {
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
      await enqueueSlackSync(db, mapping.id);
      return json({ id: mapping.id }, 201);
    });
  });
}

export function deleteSlackChannel(request: NextRequest, context: Item) {
  return withId(request, context, async (id) =>
    (await deleteChannelMapping(id))
      ? new NextResponse(null, { status: 204, headers })
      : error("Channel mapping not found.", 404),
  );
}

export function postSlackSync(request: NextRequest, context: Item) {
  return withId(request, context, (id, workspaceId) =>
    withWorkspaceDb(workspaceId, async (db) => {
      if (!(await findChannelMapping({ id })))
        return error("Channel mapping not found.", 404);
      await enqueueSlackSync(db, id);
      return json({ ok: true }, 202);
    }),
  );
}

function appOrigin(request: NextRequest) {
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  // nextUrl names the server's own host, which can differ from the browser's
  // and so from the one holding the session cookie.
  const host = request.headers.get("host");
  if (!host) return request.nextUrl.origin;
  const protocol =
    request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
    request.nextUrl.protocol.slice(0, -1);
  return new URL(`${protocol}://${host}`).origin;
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
