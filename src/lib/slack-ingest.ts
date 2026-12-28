import { and, eq, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, contextChunks, slackChannels } from "@/db/schema";
import {
  getCurrentWorkspaceId,
  resolveWorkspaceId,
  withActiveWorkspaceDb,
  withWorkspaceDb,
} from "@/db/workspaces";
import { aiConfig } from "./ai/config";
import { embedTexts } from "./ai/embeddings";
import {
  renderMessage,
  replyEventType,
  slackApi,
  SlackError,
  type SlackMessage,
  slackPages,
  userLookup,
} from "./slack-api";
import {
  findChannelMapping,
  getSlackConnection,
  saveChannelCursor,
} from "./slack-store";

const chunkSize = 4000;
const backfillDays = 30;
const ingestedSubtypes = new Set([
  undefined,
  "bot_message",
  "file_share",
  "me_message",
  "thread_broadcast",
]);

export function slackTime(ts: string) {
  return new Date(Number(ts) * 1000);
}

export function splitChunks(lines: string[], size = chunkSize) {
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    if (current && current.length + line.length + 1 > size) {
      chunks.push(current);
      current = "";
    }
    let rest = line;
    while (rest.length > size) {
      chunks.push(rest.slice(0, size));
      rest = rest.slice(size);
    }
    current = current ? `${current}\n${rest}` : rest;
  }
  if (current) chunks.push(current);
  return chunks;
}

async function withThreadLock(
  key: string,
  task: (checkLock: () => void) => Promise<void>,
) {
  const db = getDb();
  if (!db) throw new Error("Database unavailable.");
  const client = await db.$client.connect();
  let connectionError: Error | undefined;
  const onError = (error: Error) => {
    connectionError ??= error;
  };
  const checkLock = () => {
    if (connectionError) throw connectionError;
  };
  client.on("error", onError);
  let discard = true;
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      key,
    ]);
    try {
      checkLock();
      await task(checkLock);
    } finally {
      checkLock();
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
        key,
      ]);
      checkLock();
      discard = false;
    }
  } finally {
    client.off("error", onError);
    client.release(discard);
  }
}

async function fetchThread(token: string, channel: string, ts: string) {
  try {
    return await slackPages(
      "conversations.replies",
      token,
      { channel, ts, include_all_metadata: "true" },
      (page) => page.messages as SlackMessage[],
    );
  } catch (cause) {
    if (cause instanceof SlackError && cause.code === "thread_not_found")
      return [];
    throw cause;
  }
}

type Target = {
  connectionId: string;
  channelId: string;
  token: string;
  lookup: ReturnType<typeof userLookup>;
};

export async function ingestThread(
  target: Target,
  threadTs: string,
  workspaceId = getCurrentWorkspaceId(),
) {
  const { connectionId, channelId, token, lookup } = target;
  const sourceId = `${channelId}:${threadTs}`;
  const lookupWorkspace = async () =>
    (await findChannelMapping({ connectionId, channelId }))
      ? resolveWorkspaceId()
      : undefined;
  const scopedId = workspaceId
    ? await withWorkspaceDb(workspaceId, lookupWorkspace)
    : await withActiveWorkspaceDb(lookupWorkspace);
  if (!scopedId) return;
  return withThreadLock(
    `slack-thread:${scopedId}:${connectionId}:${sourceId}`,
    async (checkLock) => {
      const messages = (await fetchThread(token, channelId, threadTs)).filter(
        // The bot's own answers are not customer context.
        ({ subtype, metadata }) =>
          ingestedSubtypes.has(subtype) &&
          metadata?.event_type !== replyEventType,
      );
      const lines: string[] = [];
      let latest = 0;
      for (const message of messages) {
        const { author, text } = await renderMessage(message, lookup);
        if (!text) continue;
        lines.push(`${author}: ${text}`);
        latest = Math.max(latest, Number(message.ts));
      }
      const chunks = splitChunks(lines);
      const { model, vectors } = await embedTexts(chunks, () =>
        withWorkspaceDb(scopedId, aiConfig),
      );
      const sourceUrl = chunks.length
        ? (
            await slackApi<{ permalink: string }>("chat.getPermalink", token, {
              channel: channelId,
              message_ts: messages[0].ts,
            })
          ).permalink
        : null;

      await withWorkspaceDb(scopedId, async (tx) => {
        checkLock();
        // Re-read under lock: the channel may have been unmapped meanwhile.
        const [mapping] = await tx
          .select({
            accountId: slackChannels.accountId,
            workspaceId: slackChannels.workspaceId,
          })
          .from(slackChannels)
          .innerJoin(accounts, eq(slackChannels.accountId, accounts.id))
          .where(
            and(
              eq(slackChannels.connectionId, connectionId),
              eq(slackChannels.channelId, channelId),
              isNull(accounts.archivedAt),
            ),
          )
          .for("share", { of: slackChannels });
        if (!mapping) return;
        // A null connection is content kept from a disconnected workspace; only
        // this account's copy is superseded.
        await tx
          .delete(contextChunks)
          .where(
            and(
              or(
                eq(contextChunks.connectionId, connectionId),
                and(
                  isNull(contextChunks.connectionId),
                  eq(contextChunks.accountId, mapping.accountId),
                ),
              ),
              eq(contextChunks.source, "slack"),
              eq(contextChunks.sourceId, sourceId),
            ),
          );
        checkLock();
        if (!chunks.length) return;
        await tx.insert(contextChunks).values(
          chunks.map((content, chunkIndex) => ({
            workspaceId: mapping.workspaceId,
            accountId: mapping.accountId,
            connectionId,
            source: "slack",
            sourceId,
            sourceUrl,
            chunkIndex,
            content,
            embedding: vectors[chunkIndex],
            embeddingModel: vectors[chunkIndex] ? model : null,
          })),
        );
        const occurredAt = sql`${new Date(latest * 1000).toISOString()}::timestamptz`;
        await tx
          .update(accounts)
          .set({
            lastActivityAt: sql`GREATEST(COALESCE(${accounts.lastActivityAt}, ${occurredAt}), ${occurredAt})`,
          })
          .where(eq(accounts.id, mapping.accountId));
        checkLock();
      });
    },
  );
}

// Backfills threads active since the channel's cursor. The history window is
// kept open so missed replies to recent threads are picked up too.
export async function syncChannel(mappingId: string, workspaceId?: string) {
  const lookup = async () => {
    const mapping = await findChannelMapping({ id: mappingId });
    if (!mapping) return;
    const connection = await getSlackConnection({ id: mapping.connectionId });
    return (
      connection && {
        connection,
        channelId: mapping.channelId,
        workspaceId: resolveWorkspaceId(),
      }
    );
  };
  const scope = workspaceId
    ? await withWorkspaceDb(workspaceId, lookup)
    : await withActiveWorkspaceDb(lookup);
  if (!scope) return;
  const { connection, channelId } = scope;
  const { token } = connection;
  const since = connection.syncCursors[channelId];
  const windowStart =
    Math.floor(Date.now() / 1000) - backfillDays * 24 * 60 * 60;
  const oldest = String(Math.min(Number(since ?? windowStart), windowStart));
  const history = await slackPages(
    "conversations.history",
    token,
    { channel: channelId, oldest },
    (page) => page.messages as SlackMessage[],
  );
  const target = {
    connectionId: connection.id,
    channelId,
    token,
    lookup: userLookup(token),
  };
  let cursor = since ?? oldest;
  for (const message of history.reverse()) {
    const activeAt = message.latest_reply ?? message.ts;
    if (since && Number(activeAt) <= Number(since)) continue;
    await ingestThread(
      target,
      message.thread_ts ?? message.ts,
      scope.workspaceId,
    );
    if (Number(activeAt) > Number(cursor)) cursor = activeAt;
  }
  await withWorkspaceDb(scope.workspaceId, () =>
    saveChannelCursor(mappingId, channelId, cursor),
  );
}
