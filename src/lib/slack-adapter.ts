import type { IntegrationAdapter } from "./integration-adapter";
import { replyEventType, slackApi, SlackError } from "./slack-api";

export interface SlackAdapter extends IntegrationAdapter<"slack"> {
  /** `channel` may be a user ID, which sends a direct message. */
  postMessage(channel: string, text: string, threadTs?: string): Promise<void>;
  /** Null when no member of this workspace has the email. */
  findMember(email: string): Promise<string | null>;
  member(userId: string): Promise<{ email: string | null } | null>;
  isShared(channelId: string): Promise<boolean>;
}

type Member = {
  id: string;
  team_id?: string;
  is_bot?: boolean;
  is_stranger?: boolean;
  deleted?: boolean;
  profile?: { email?: string };
};

// Mock and live differ only in SLACK_BASE_URL.
export function slackAdapter(token: string, teamId: string): SlackAdapter {
  // Guests from other organizations in shared channels are not members.
  const own = (user: Member) =>
    user.team_id === teamId &&
    !user.is_bot &&
    !user.is_stranger &&
    !user.deleted;
  const lookup = async (method: string, params: Record<string, string>) => {
    try {
      const { user } = await slackApi<{ user: Member }>(method, token, params);
      return own(user) ? user : null;
    } catch (cause) {
      if (
        cause instanceof SlackError &&
        ["user_not_found", "users_not_found"].includes(cause.code)
      )
        return null;
      throw cause;
    }
  };
  return {
    provider: "slack",
    async postMessage(channel, text, threadTs) {
      await slackApi("chat.postMessage", token, {
        channel,
        text,
        unfurl_links: "false",
        metadata: JSON.stringify({
          event_type: replyEventType,
          event_payload: {},
        }),
        ...(threadTs && { thread_ts: threadTs }),
      });
    },
    async findMember(email) {
      return (await lookup("users.lookupByEmail", { email }))?.id ?? null;
    },
    async member(userId) {
      const user = await lookup("users.info", { user: userId });
      return user && { email: user.profile?.email ?? null };
    },
    async isShared(channelId) {
      const { channel } = await slackApi<{
        channel: {
          is_ext_shared?: boolean;
          is_pending_ext_shared?: boolean;
        };
      }>("conversations.info", token, { channel: channelId });
      return Boolean(channel.is_ext_shared || channel.is_pending_ext_shared);
    },
  };
}

/** Keeps content from becoming mentions or links. */
export const slackText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function appLink(url: string, label: string) {
  const origin = process.env.APP_URL || "http://localhost:3000";
  const target = new URL(url, origin).href.replaceAll("|", "%7C");
  return `<${slackText(target)}|${slackText(label)}>`;
}
