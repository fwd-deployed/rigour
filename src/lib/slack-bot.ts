import { and, eq, sql } from "drizzle-orm";
import { slackChannels, users, workspaceMembers } from "@/db/schema";
import { resolveWorkspaceId, withActiveWorkspaceDb } from "@/db/workspaces";
import { askAgent } from "./agent/agent";
import { resolveScope } from "./agent/records";
import type { AgentReply } from "./agent/types";
import { appLink, slackAdapter, slackText } from "./slack-adapter";
import { deliverOnce } from "./slack-deliveries";
import { getSlackConnection } from "./slack-store";

const maxQuestion = 2000;

export function formatReply({ answer, citations, drafts }: AgentReply) {
  // The web wording points at an approval card, which Slack does not have.
  const lines = drafts.length ? [] : [slackText(answer)];
  if (citations.length)
    lines.push(
      "",
      "Sources:",
      ...citations.map(
        ({ number, url, source_type }) =>
          `[${number}] ${appLink(url, source_type.replaceAll("_", " "))}`,
      ),
    );
  if (drafts.length)
    lines.push(
      "",
      "Draft (not saved, and it does not appear in Rigour):",
      ...drafts.map(
        ({ body }) => `• ${slackText(body.title ?? body.summary!)}`,
      ),
      `To save it, send the same request to the agent in ${appLink("/", "Rigour")} (Cmd+J or Ctrl+J) and approve it there.`,
    );
  return lines.join("\n");
}

export async function answerSlackQuestion(message: {
  teamId: string;
  channelId: string;
  userId: string;
  text: string;
  ts: string;
  threadTs?: string;
  directMessage: boolean;
}) {
  const { teamId, channelId, userId, ts, directMessage } = message;
  const connection = await getSlackConnection({ teamId });
  if (!connection) return;
  const slack = slackAdapter(connection.token, teamId);
  const question = message.text
    .replace(/<@[A-Z0-9]+(\|[^>]*)?>/g, "")
    .trim()
    .slice(0, maxQuestion);
  if (!question) return;

  // Answers draw on every account, so only Rigour users get them.
  const member = await slack.member(userId);
  const email = member?.email?.toLowerCase();
  if (!email) return;
  const [user] = await withActiveWorkspaceDb(async (db) =>
    db
      .select({ id: users.id })
      .from(users)
      .innerJoin(
        workspaceMembers,
        and(
          eq(workspaceMembers.userId, users.id),
          eq(workspaceMembers.workspaceId, resolveWorkspaceId()),
        ),
      )
      .where(eq(sql`lower(${users.email})`, email)),
  );
  if (!user) return;

  // Includes archived accounts: their channels must not widen to the workspace.
  const [mapping] = directMessage
    ? []
    : await withActiveWorkspaceDb(async (db) =>
        db
          .select({ accountId: slackChannels.accountId })
          .from(slackChannels)
          .where(
            and(
              eq(slackChannels.connectionId, connection.id),
              eq(slackChannels.channelId, channelId),
            ),
          ),
      );
  // Channel readers may lack a Rigour login, so only an account's own internal
  // channel gets a reply there. Anything else goes to the asker's DM.
  const privately =
    !directMessage && (!mapping || (await slack.isShared(channelId)));
  const channel = privately ? userId : channelId;
  const thread = privately ? undefined : (message.threadTs ?? ts);

  await deliverOnce(`reply:${teamId}:${channelId}:${ts}`, async () => {
    const scope = await resolveScope(
      mapping && { type: "account", id: mapping.accountId },
    );
    let reply: string;
    try {
      reply = scope
        ? formatReply(
            await askAgent(scope, [{ role: "user", content: question }]),
          )
        : "This channel's account is archived, so I cannot answer here.";
    } catch (cause) {
      console.error(
        "Slack answer failed.",
        cause instanceof Error ? cause.message : "",
      );
      reply =
        "I could not answer: check that the configured AI provider is running.";
    }
    await slack.postMessage(channel, reply, thread);
  });
}
