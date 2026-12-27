export class SlackError extends Error {
  constructor(readonly code: string) {
    super(`Slack API error: ${code}`);
  }
}

export type SlackMessage = {
  ts: string;
  thread_ts?: string;
  user?: string;
  username?: string;
  text?: string;
  subtype?: string;
  reply_count?: number;
  latest_reply?: string;
  metadata?: { event_type?: string };
};

/** Marks the bot's answers so ingestion can skip them. */
export const replyEventType = "rigour_reply";

export type SlackUser = {
  id: string;
  team_id?: string;
  is_stranger?: boolean;
  real_name?: string;
  name?: string;
  profile?: { email?: string; display_name?: string };
};

// SLACK_BASE_URL points local development and tests at the mock in mock-slack/.
export function slackUrl(path: string) {
  return `${process.env.SLACK_BASE_URL || "https://slack.com"}${path}`;
}

const retries = 3;
const maxWaitSeconds = 60;

export async function slackApi<T>(
  method: string,
  token: string | null,
  params: Record<string, string> = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(slackUrl(`/api/${method}`), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429 && attempt < retries) {
      const wait = Number(response.headers.get("retry-after")) || 1;
      if (wait <= maxWaitSeconds) {
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
    }
    if (!response.ok) throw new SlackError(`http_${response.status}`);
    const body = (await response.json()) as { ok: boolean; error?: string };
    if (!body.ok) throw new SlackError(body.error ?? "unknown_error");
    return body as T;
  }
}

export async function slackPages<T>(
  method: string,
  token: string,
  params: Record<string, string>,
  items: (page: Record<string, unknown>) => T[],
) {
  const results: T[] = [];
  let cursor = "";
  do {
    const page = await slackApi<
      Record<string, unknown> & {
        response_metadata?: { next_cursor?: string };
      }
    >(method, token, { limit: "200", ...params, ...(cursor && { cursor }) });
    results.push(...items(page));
    cursor = page.response_metadata?.next_cursor ?? "";
  } while (cursor);
  return results;
}

export function userName(user: SlackUser) {
  return user.profile?.display_name || user.real_name || user.name || user.id;
}

export function userLookup(token: string) {
  const cache = new Map<string, Promise<SlackUser | null>>();
  return (id: string) => {
    let user = cache.get(id);
    if (!user) {
      user = slackApi<{ user: SlackUser }>("users.info", token, {
        user: id,
      }).then(
        (body) => body.user,
        (cause) => {
          if (cause instanceof SlackError && cause.code === "user_not_found")
            return null;
          throw cause;
        },
      );
      cache.set(id, user);
    }
    return user;
  };
}

export async function renderMessage(
  message: SlackMessage,
  lookup: ReturnType<typeof userLookup>,
) {
  const name = async (id: string) => {
    const user = await lookup(id);
    return user ? userName(user) : id;
  };
  let text = message.text ?? "";
  for (const [mention, id] of text.matchAll(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g))
    text = text.replace(mention, `@${await name(id)}`);
  text = text
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1")
    .replace(/<((?:https?|mailto):[^>|]+)\|([^>]*)>/g, "$2 ($1)")
    .replace(/<((?:https?|mailto):[^>]+)>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  const author = message.user
    ? await name(message.user)
    : message.username || "Bot";
  return { author, text: text.trim() };
}
