import { and, eq, isNull, sql } from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  activities,
  asks,
  slackCaptures,
  slackChannels,
  users,
} from "@/db/schema";
import {
  renderMessage,
  slackApi,
  type SlackMessage,
  slackPages,
  userLookup,
  userName,
} from "./slack-api";
import { slackTime } from "./slack-ingest";
import {
  type ChannelMapping,
  findChannelMapping,
  getSlackConnection,
} from "./slack-store";

export type CaptureKind = "ask" | "followup";

export function captureKind(reaction: string): CaptureKind | undefined {
  const name = reaction.split("::")[0];
  const configured = (value: string | undefined, fallback: string) =>
    value?.replaceAll(":", "").trim() || fallback;
  if (name === configured(process.env.SLACK_ASK_EMOJI, "rigour")) return "ask";
  if (name === configured(process.env.SLACK_FOLLOWUP_EMOJI, "rigour_followup"))
    return "followup";
}

export function captureTitle(text: string) {
  const line = text.split("\n").find((part) => part.trim()) ?? "Slack message";
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

type Capture = {
  mapping: ChannelMapping;
  messageTs: string;
  kind: CaptureKind;
  title: string;
  description: string;
  url: string;
  reactorEmail?: string;
};

function saveCapture(capture: Capture) {
  return withActiveWorkspaceDb(async (db) => {
    const { mapping, messageTs, kind } = capture;
    return db.transaction(async (tx) => {
      // The mapping may have been removed during the Slack lookups.
      const [current] = await tx
        .select({ id: slackChannels.id })
        .from(slackChannels)
        .where(eq(slackChannels.id, mapping.id))
        .for("share");
      if (!current) return;
      const [account] = await tx
        .update(accounts)
        .set({ lastActivityAt: sql`now()` })
        .where(
          and(eq(accounts.id, mapping.accountId), isNull(accounts.archivedAt)),
        )
        .returning({
          id: accounts.id,
          fdeOwnerId: accounts.fdeOwnerId,
          workspaceId: accounts.workspaceId,
        });
      if (!account) return;
      const [claim] = await tx
        .insert(slackCaptures)
        .values({
          workspaceId: account.workspaceId,
          connectionId: mapping.connectionId,
          channelId: mapping.channelId,
          messageTs,
          kind,
        })
        .onConflictDoNothing()
        .returning({ id: slackCaptures.id });
      if (!claim) return;

      if (kind === "ask") {
        const [ask] = await tx
          .insert(asks)
          .values({
            workspaceId: account.workspaceId,
            accountId: account.id,
            title: capture.title,
            description: capture.description,
            kind: "Delivery Task",
            waitingOn: "FDE",
            status: "Open",
            priority: "P2",
            externalUrl: capture.url,
            tags: ["slack"],
          })
          .returning({ id: asks.id });
        await tx
          .update(slackCaptures)
          .set({ askId: ask.id })
          .where(eq(slackCaptures.id, claim.id));
        return;
      }

      const [author] = capture.reactorEmail
        ? await tx
            .select({ id: users.id })
            .from(users)
            .where(
              sql`lower(${users.email}) = ${capture.reactorEmail.toLowerCase()}`,
            )
        : [];
      const [activity] = await tx
        .insert(activities)
        .values({
          workspaceId: account.workspaceId,
          accountId: account.id,
          kind: "Follow-up",
          summary: `${capture.title}\n${capture.url}`,
          authorId: author?.id ?? account.fdeOwnerId,
          occurredAt: sql`now()`,
        })
        .returning({ id: activities.id });
      await tx
        .update(slackCaptures)
        .set({ activityId: activity.id })
        .where(eq(slackCaptures.id, claim.id));
    });
  });
}

export async function captureReaction(input: {
  teamId: string;
  channelId: string;
  messageTs: string;
  userId: string;
  kind: CaptureKind;
}) {
  const connection = await getSlackConnection({ teamId: input.teamId });
  if (!connection) return;
  const mapping = await findChannelMapping({
    connectionId: connection.id,
    channelId: input.channelId,
  });
  if (!mapping) return;

  const { token } = connection;
  const lookup = userLookup(token);
  // Slack Connect channels include customers; only our workspace may capture.
  const reactor = await lookup(input.userId);
  if (reactor?.team_id !== connection.teamId || reactor.is_stranger) return;

  const messages = await slackPages(
    "conversations.replies",
    token,
    { channel: input.channelId, ts: input.messageTs },
    (page) => page.messages as SlackMessage[],
  );
  const message = messages.find(({ ts }) => ts === input.messageTs);
  if (!message) return;
  const { author, text } = await renderMessage(message, lookup);
  const { permalink } = await slackApi<{ permalink: string }>(
    "chat.getPermalink",
    token,
    { channel: input.channelId, message_ts: input.messageTs },
  );

  await saveCapture({
    mapping,
    messageTs: input.messageTs,
    kind: input.kind,
    title: captureTitle(text),
    description: `${text}\n\n— ${author} in #${mapping.name}, ${slackTime(message.ts).toISOString().slice(0, 10)}. Captured by ${userName(reactor)}.`,
    url: permalink,
    reactorEmail: reactor.profile?.email,
  });
}
