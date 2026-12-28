import { createHmac, timingSafeEqual } from "node:crypto";
import { withWorkspaceDb } from "@/db/workspaces";
import { userLookup } from "./slack-api";
import { answerSlackQuestion } from "./slack-bot";
import { captureKind, captureReaction } from "./slack-capture";
import { ingestThread } from "./slack-ingest";
import {
  findSlackConnection,
  findSlackWorkspace,
  getSlackConnection,
  renameChannel,
} from "./slack-store";

const maxAgeSeconds = 5 * 60;

export function verifySlackSignature(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  now = Date.now(),
) {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > maxAgeSeconds) return false;
  const expected = Buffer.from(
    `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`,
  );
  const actual = Buffer.from(signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

type MessageRef = { ts?: string; thread_ts?: string };

export type SlackEventPayload = {
  type?: string;
  challenge?: string;
  event_id?: string;
  team_id?: string;
  authorizations?: { team_id?: string; user_id?: string }[];
  event?: MessageRef & {
    type?: string;
    subtype?: string;
    channel?: string;
    channel_type?: string;
    text?: string;
    bot_id?: string;
    old_channel_id?: string;
    new_channel_id?: string;
    user?: string;
    reaction?: string;
    message?: MessageRef;
    previous_message?: MessageRef;
    deleted_ts?: string;
    item?: { type?: string; channel?: string; ts?: string };
  };
};

export function slackEventTeam(payload: SlackEventPayload) {
  // In shared channels team_id may name the other organization.
  return payload.authorizations?.[0]?.team_id ?? payload.team_id;
}

export async function handleSlackEvent(
  payload: SlackEventPayload,
  workspaceId?: string,
) {
  const { event } = payload;
  const teamId = slackEventTeam(payload);
  if (!event || !teamId) return;
  workspaceId ??= await findSlackWorkspace(teamId);
  if (!workspaceId) return;

  if (event.type === "reaction_added") {
    const kind = event.reaction && captureKind(event.reaction);
    const { item, user } = event;
    if (!kind || !user || item?.type !== "message") return;
    const { channel: channelId, ts: messageTs } = item;
    if (!channelId || !messageTs) return;
    await withWorkspaceDb(workspaceId, () =>
      captureReaction({
        teamId,
        channelId,
        messageTs,
        userId: user,
        kind,
      }),
    );
    return;
  }

  if (event.type === "channel_id_changed") {
    const { old_channel_id: from, new_channel_id: to } = event;
    if (from && to)
      await withWorkspaceDb(workspaceId, async () => {
        const connection = await findSlackConnection({ teamId });
        if (connection) await renameChannel(connection.id, from, to);
      });
    return;
  }

  const directMessage = event.type === "message" && event.channel_type === "im";
  if (event.type === "app_mention" || directMessage) {
    const { channel, user, text, ts, thread_ts: threadTs } = event;
    // Edits, deletions, and bots (including this one) are not questions.
    if (event.subtype || event.bot_id || !channel || !user || !text || !ts)
      return;
    if (user === payload.authorizations?.[0]?.user_id) return;
    await withWorkspaceDb(workspaceId, () =>
      answerSlackQuestion({
        teamId,
        channelId: channel,
        userId: user,
        text,
        ts,
        threadTs,
        directMessage,
      }),
    );
    return;
  }

  if (event.type !== "message" || !event.channel) return;
  const message =
    event.subtype === "message_changed"
      ? event.message
      : event.subtype === "message_deleted"
        ? (event.previous_message ?? { ts: event.deleted_ts })
        : event;
  const threadTs = message?.thread_ts ?? message?.ts;
  if (!threadTs) return;
  const connection = await withWorkspaceDb(workspaceId, () =>
    getSlackConnection({ teamId }),
  );
  if (!connection) return;
  await ingestThread(
    {
      connectionId: connection.id,
      channelId: event.channel,
      token: connection.token,
      lookup: userLookup(connection.token),
    },
    threadTs,
    workspaceId,
  );
}
