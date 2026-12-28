import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import {
  appId,
  botToken,
  botUserId,
  channels,
  externalTeamId,
  type MockMessage,
  seedMessages,
  teamId,
  users,
} from "./fixtures";

type Params = Record<string, string>;

class SlackFailure extends Error {}

function fail(code: string): never {
  throw new SlackFailure(code);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}

async function readForm(request: IncomingMessage): Promise<Params> {
  let body = "";
  for await (const chunk of request) body += chunk;
  return Object.fromEntries(new URLSearchParams(body));
}

function page<T>(items: T[], params: Params) {
  const start = Number(params.cursor || 0);
  const end = start + Number(params.limit || 100);
  return {
    items: items.slice(start, end),
    has_more: end < items.length,
    response_metadata: {
      next_cursor: end < items.length ? String(end) : "",
    },
  };
}

export const tokenLifetimeSeconds = 12 * 60 * 60;

export function createSlackMock(options: {
  appUrl: string;
  signingSecret: string;
  /** Issue expiring bot tokens with single-use refresh tokens. */
  tokenRotation?: boolean;
}) {
  const messages: MockMessage[] = seedMessages();
  const directMessages: { channel: string; text: string; ts: string }[] = [];
  let lastTs = 0;
  let notice = "";
  const accessTokens = new Set([botToken]);
  const refreshTokens = new Set<string>();
  let refreshes = 0;
  let issued = 0;

  function rotatedTokens() {
    issued++;
    const access = `xoxe.xoxb-mock-${issued}`;
    const refresh = `xoxe-1-mock-${issued}`;
    accessTokens.add(access);
    refreshTokens.add(refresh);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: tokenLifetimeSeconds,
    };
  }

  function nextTs() {
    lastTs = Math.max(Date.now() * 1000, lastTs + 1);
    return (lastTs / 1_000_000).toFixed(6);
  }

  function channelInfo(id: string) {
    const channel = channels.find((item) => item.id === id);
    if (!channel) fail("channel_not_found");
    return {
      id: channel.id,
      name: channel.name,
      is_channel: !channel.is_private,
      is_group: channel.is_private,
      is_private: channel.is_private,
      is_archived: false,
      is_member: true,
      is_ext_shared: channel.shared,
    };
  }

  function find(channel: string, ts: string) {
    return (
      messages.find((item) => item.channel === channel && item.ts === ts) ??
      fail("message_not_found")
    );
  }

  function view(message: MockMessage) {
    const replies = messages.filter(
      (item) =>
        item.channel === message.channel &&
        item.thread_ts === message.ts &&
        item.ts !== message.ts,
    );
    return {
      type: "message",
      user: message.user,
      text: message.text,
      ts: message.ts,
      team: users.find((user) => user.id === message.user)?.team_id,
      ...(message.metadata && { metadata: message.metadata }),
      ...(message.thread_ts && { thread_ts: message.thread_ts }),
      ...(replies.length && {
        thread_ts: message.ts,
        reply_count: replies.length,
        latest_reply: replies.at(-1)!.ts,
      }),
    };
  }

  const methods: Record<string, (params: Params) => object> = {
    "auth.test": () => ({
      url: "https://rigour-mock.slack.com/",
      team: "Rigour Mock",
      user: "rigour",
      team_id: teamId,
      user_id: botUserId,
      bot_id: "B0MOCK001",
    }),
    "oauth.v2.access": (params) => {
      const { client_id, client_secret, grant_type } = params;
      if (!client_id || !client_secret) fail("invalid_client_id");
      if (grant_type === "refresh_token") {
        if (!refreshTokens.delete(params.refresh_token))
          fail("invalid_refresh_token");
        refreshes++;
        return { token_type: "bot", ...rotatedTokens() };
      }
      if (params.code !== "mock-code") fail("invalid_code");
      return {
        ...(options.tokenRotation
          ? rotatedTokens()
          : { access_token: botToken }),
        token_type: "bot",
        scope:
          "app_mentions:read,channels:history,channels:read,chat:write,groups:history,groups:read,im:history,reactions:read,users:read,users:read.email",
        bot_user_id: botUserId,
        app_id: appId,
        team: { id: teamId, name: "Rigour Mock" },
      };
    },
    "users.conversations": (params) => {
      const { items, response_metadata } = page(channels, params);
      return {
        channels: items.map(({ id }) => channelInfo(id)),
        response_metadata,
      };
    },
    "conversations.info": ({ channel }) => ({ channel: channelInfo(channel) }),
    "conversations.history": (params) => {
      channelInfo(params.channel);
      const history = messages
        .filter(
          (item) =>
            item.channel === params.channel &&
            (!item.thread_ts || item.thread_ts === item.ts) &&
            Number(item.ts) > Number(params.oldest || 0),
        )
        .sort((a, b) => Number(b.ts) - Number(a.ts));
      const { items, ...rest } = page(history, params);
      return { messages: items.map(view), ...rest };
    },
    "conversations.replies": (params) => {
      channelInfo(params.channel);
      const target = messages.find(
        (item) => item.channel === params.channel && item.ts === params.ts,
      );
      const thread =
        target?.thread_ts && target.thread_ts !== target.ts
          ? [target]
          : messages.filter(
              (item) =>
                item.channel === params.channel &&
                (item.ts === params.ts || item.thread_ts === params.ts),
            );
      if (!thread.length) fail("thread_not_found");
      const { items, ...rest } = page(thread, params);
      return { messages: items.map(view), ...rest };
    },
    "chat.getPermalink": ({ channel, message_ts }) => {
      find(channel, message_ts);
      return {
        channel,
        permalink: `https://rigour-mock.slack.com/archives/${channel}/p${message_ts.replace(".", "")}`,
      };
    },
    "chat.postMessage": ({ channel, text, thread_ts, metadata }) => {
      const ts = nextTs();
      // A user ID addresses the app's direct message with that user.
      if (/^[UD]/.test(channel)) {
        directMessages.push({ channel: `D${channel.slice(1)}`, text, ts });
        return { channel: `D${channel.slice(1)}`, ts };
      }
      channelInfo(channel);
      messages.push({
        channel,
        user: botUserId,
        text,
        ts,
        ...(thread_ts && { thread_ts }),
        ...(metadata && { metadata: JSON.parse(metadata) }),
      });
      return { channel, ts };
    },
    "users.lookupByEmail": ({ email }) => ({
      user:
        users.find(
          (item) => item.profile.email?.toLowerCase() === email?.toLowerCase(),
        ) ?? fail("users_not_found"),
    }),
    "users.info": ({ user }) => ({
      user: users.find((item) => item.id === user) ?? fail("user_not_found"),
    }),
  };

  async function send(payload: object) {
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", options.signingSecret)
      .update(`v0:${timestamp}:${body}`)
      .digest("hex");
    const response = await fetch(`${options.appUrl}/api/slack/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": timestamp,
        "X-Slack-Signature": `v0=${signature}`,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    return response.status;
  }

  function deliver(channel: string, event: object, shared?: boolean) {
    const author = users.find(
      (user) => "user" in event && user.id === event.user,
    );
    return send({
      token: "mock-verification-token",
      // Slack Connect events may name the other organization here.
      team_id: author?.team_id ?? teamId,
      api_app_id: appId,
      type: "event_callback",
      event_id: `Ev${randomUUID().replaceAll("-", "").slice(0, 10)}`,
      event_time: Math.floor(Date.now() / 1000),
      authorizations: [{ team_id: teamId, user_id: botUserId, is_bot: true }],
      is_ext_shared_channel: shared ?? channelInfo(channel).is_ext_shared,
      event,
    });
  }

  function messageEvent(channel: string, fields: object) {
    const channelType = channelInfo(channel).is_private ? "group" : "channel";
    const ts = nextTs();
    return {
      type: "message",
      channel,
      channel_type: channelType,
      ts,
      event_ts: ts,
      ...fields,
    };
  }

  // What a person would do in Slack; each action emits the matching event.
  const actions: Record<string, (params: Params) => Promise<object>> = {
    async verify() {
      const status = await send({
        token: "mock-verification-token",
        type: "url_verification",
        challenge: randomUUID(),
      });
      return { status };
    },
    async message({ channel, user, text, thread_ts }) {
      if (thread_ts) find(channel, thread_ts);
      const message = {
        channel,
        user,
        text,
        ts: nextTs(),
        ...(thread_ts && { thread_ts }),
      };
      const event = messageEvent(channel, {
        ...view(message),
        event_ts: message.ts,
      });
      messages.push(message);
      return { ts: message.ts, status: await deliver(channel, event) };
    },
    async edit({ channel, ts, text }) {
      const message = find(channel, ts);
      const previous = view(message);
      message.text = text;
      const event = messageEvent(channel, {
        subtype: "message_changed",
        hidden: true,
        message: view(message),
        previous_message: previous,
      });
      return { ts, status: await deliver(channel, event) };
    },
    async delete({ channel, ts }) {
      const previous = view(find(channel, ts));
      messages.splice(messages.indexOf(find(channel, ts)), 1);
      const event = messageEvent(channel, {
        subtype: "message_deleted",
        hidden: true,
        deleted_ts: ts,
        previous_message: previous,
      });
      return { ts, status: await deliver(channel, event) };
    },
    async mention({ channel, user, text }) {
      const message = {
        channel,
        user,
        text: `<@${botUserId}> ${text}`,
        ts: nextTs(),
      };
      messages.push(message);
      const status = await deliver(channel, {
        ...view(message),
        type: "app_mention",
        channel,
        event_ts: message.ts,
      });
      return { ts: message.ts, status };
    },
    async dm({ user, text }) {
      if (!users.some((item) => item.id === user)) fail("user_not_found");
      const channel = `D${user.slice(1)}`;
      const ts = nextTs();
      const event = {
        type: "message",
        channel,
        channel_type: "im",
        user,
        text,
        ts,
        event_ts: ts,
      };
      return { ts, status: await deliver(channel, event, false) };
    },
    async reaction({ channel, ts, user, reaction }) {
      const message = find(channel, ts);
      const status = await deliver(channel, {
        type: "reaction_added",
        user,
        reaction,
        item_user: message.user,
        item: { type: "message", channel, ts },
        event_ts: nextTs(),
      });
      return { ts, status };
    },
  };

  function select(name: string, values: [string, string][]) {
    return `<label>${name} <select name="${name}">${values
      .map(
        ([value, label]) =>
          `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`,
      )
      .join("")}</select></label>`;
  }

  function simulator() {
    const channelField = () =>
      select(
        "channel",
        channels.map(({ id, name }) => [id, `#${name}`]),
      );
    const userField = () =>
      select(
        "user",
        users.map((user) => [
          user.id,
          `${user.real_name}${user.team_id === externalTeamId ? " (customer)" : ""}`,
        ]),
      );
    const rows = messages
      .map((message) => {
        const hidden = `<input type="hidden" name="channel" value="${message.channel}"><input type="hidden" name="ts" value="${message.ts}">`;
        const author = users.find((user) => user.id === message.user);
        return `<li><p><b>#${channelInfo(message.channel).name}</b> ${escapeHtml(author?.real_name ?? "Rigour bot")}: ${escapeHtml(message.text)} <small>ts ${message.ts}</small></p>
<form method="post" action="/mock/reaction">${hidden}${userField()} <label>reaction <input name="reaction" value="rigour" list="emoji"></label> <button>React</button></form>
<form method="post" action="/mock/delete">${hidden}<button>Delete</button></form></li>`;
      })
      .join("");
    return `<!doctype html><meta charset="utf-8"><title>Mock Slack</title>
<h1>Mock Slack</h1><p>Events go to ${escapeHtml(options.appUrl)}. Bot token: <code>${botToken}</code></p>
<p role="status">${escapeHtml(notice)}</p>
<form method="post" action="/mock/message">${channelField()} ${userField()} <label>thread ts <input name="thread_ts"></label> <label>text <input name="text" required></label> <button>Post message</button></form>
<h2>Ask @rigour</h2>
<form method="post" action="/mock/mention">${channelField()} ${userField()} <label>question <input name="text" required></label> <button>Mention @rigour</button></form>
<form method="post" action="/mock/dm">${userField()} <label>question <input name="text" required></label> <button>Send DM</button></form>
<h2>Direct messages from Rigour (reload to update)</h2>
<ul>${directMessages
      .map(
        ({ channel, text }) =>
          `<li><b>${escapeHtml(users.find((user) => `D${user.id.slice(1)}` === channel)?.real_name ?? channel)}</b><pre>${escapeHtml(text)}</pre></li>`,
      )
      .join("")}</ul>
<h2>Channels</h2>
<datalist id="emoji"><option value="rigour"><option value="rigour_followup"></datalist>
<ul>${rows}</ul>`;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://mock");
    const json = (status: number, body: object) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      if (request.method === "GET" && url.pathname === "/") {
        response.writeHead(200, { "Content-Type": "text/html" });
        return response.end(simulator());
      }
      if (url.pathname === "/oauth/v2/authorize") {
        const target = new URL(url.searchParams.get("redirect_uri") ?? "");
        target.searchParams.set("code", "mock-code");
        target.searchParams.set("state", url.searchParams.get("state") ?? "");
        response.writeHead(302, { Location: target.href });
        return response.end();
      }
      if (request.method !== "POST") return json(404, { error: "not_found" });
      const params = await readForm(request);
      if (url.pathname.startsWith("/api/")) {
        const name = url.pathname.slice(5);
        if (!Object.hasOwn(methods, name)) fail("unknown_method");
        if (
          name !== "oauth.v2.access" &&
          !accessTokens.has(
            request.headers.authorization?.replace(/^Bearer /, "") ?? "",
          )
        )
          fail("invalid_auth");
        return json(200, { ok: true, ...methods[name](params) });
      }
      const name = url.pathname.replace("/mock/", "");
      if (!Object.hasOwn(actions, name))
        return json(404, { error: "not_found" });
      const result = await actions[name](params);
      if (!request.headers.accept?.includes("text/html"))
        return json(200, { ok: true, ...result });
      notice = `Sent ${name}: ${JSON.stringify(result)}`;
      response.writeHead(303, { Location: "/" });
      return response.end();
    } catch (cause) {
      // The Web API reports errors with HTTP 200 and ok: false.
      if (cause instanceof SlackFailure)
        return json(200, { ok: false, error: cause.message });
      return json(502, {
        ok: false,
        error: cause instanceof Error ? cause.message : "mock_failed",
      });
    }
  });
  return Object.assign(server, {
    directMessages,
    refreshCount: () => refreshes,
  });
}
