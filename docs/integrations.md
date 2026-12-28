# Integrations

## Slack

Set `INTEGRATION_ENCRYPTION_KEY` (`openssl rand -hex 32`), then create the Slack app.

### App manifest

At <https://api.slack.com/apps>, choose **Create New App** > **From a manifest** and paste this, replacing `https://rigour.example.com` with your `APP_URL`:

```yaml
display_information:
  name: Rigour
features:
  app_home:
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
  bot_user:
    display_name: rigour
    always_online: false
oauth_config:
  redirect_urls:
    - https://rigour.example.com/api/slack/oauth/callback
  scopes:
    bot:
      - app_mentions:read
      - channels:history
      - channels:read
      - chat:write
      - groups:history
      - groups:read
      - im:history
      - reactions:read
      - users:read
      - users:read.email
settings:
  event_subscriptions:
    request_url: https://rigour.example.com/api/slack/events
    bot_events:
      - app_mention
      - channel_id_changed
      - message.channels
      - message.groups
      - message.im
      - reaction_added
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: true
```

### Bot scopes

| Scope                                | Used for                                          |
| ------------------------------------ | ------------------------------------------------- |
| `app_mentions:read`, `im:history`    | Answering `@rigour` mentions and direct messages. |
| `channels:history`, `groups:history` | Ingesting public and private channel threads.     |
| `channels:read`, `groups:read`       | Listing channels to map to accounts.              |
| `chat:write`                         | Bot replies and briefs.                           |
| `reactions:read`                     | Creating Asks and Follow-ups from reactions.      |
| `users:read`, `users:read.email`     | Naming authors and matching them to members.      |

### Credentials

Set `SLACK_SIGNING_SECRET`, `SLACK_CLIENT_ID`, and `SLACK_CLIENT_SECRET` from **Basic Information**. Rigour reads them through the [`oauth` extension hook](extensions.md), whose default reads these variables.

### Connecting a workspace

On the **Integrations** page, a workspace admin either:

- selects **Add to Slack**. The OAuth state is encrypted, expires after 10 minutes, and only completes for the Rigour workspace and user that started it; or
- installs the app from Slack and pastes its bot token (`xoxb-…`). This requires token rotation to be off (`token_rotation_enabled: false`), because a rotating token expires after 12 hours.

A Slack workspace can be linked to one Rigour workspace.

### Token rotation

With rotation on, Slack issues an expiring access token and a single-use refresh token. Both are stored encrypted. Rigour refreshes the access token shortly before it expires, under a Postgres advisory lock so that web and worker processes refresh it only once. If Slack rejects the refresh token, select **Add to Slack** again. Slack does not allow rotation to be turned off once enabled.

### Events and Slack Connect

Slack must reach `/api/slack/events` from the internet. Allow that one path through your access layer; it rejects requests without a valid Slack signature. Events are routed to the Rigour workspace that installed the app (`authorizations[0].team_id`), including events from Slack Connect channels shared with another organization. Invite the app to each channel and map the channel to an account.

## Linear

1. In Linear's **Settings → API**, create an OAuth application. Register `https://rigour.example.com/api/linear/oauth/callback` as its callback URL, replacing the origin with your Rigour `APP_URL`. Rigour requests the `read` and `write` scopes.
2. Configure the app's webhook for **Issues**, with URL `https://rigour.example.com/api/linear/webhook`. Allow that path through your access layer so Linear can deliver events.
3. Set `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET` from the app, `LINEAR_WEBHOOK_SECRET` to its webhook signing secret, and `INTEGRATION_ENCRYPTION_KEY` if not already set. The default [OAuth extension](extensions.md) reads the Linear settings from these variables.
4. As a Rigour workspace admin, open **Integrations → Connect Linear** and authorize the app. A Linear organization can be linked to only one Rigour workspace. Reconnect from that workspace if authorization expires or is revoked.

Rigour stores access and refresh tokens encrypted and refreshes expiring tokens automatically. Set `TRACKER_SYNC_MODE=live` to send ask status changes back to Linear with the owning workspace's OAuth credentials. In the default mock mode, outbound changes are just logged.

When a signed Issue webhook reports completion, Rigour uses its `organizationId` to find the connected workspace. Only asks in that workspace are eligible to complete. Events for unknown organizations are ignored. Organization-less deliveries are accepted only in self-hosted mode, where the [local mock command](local-setup.md#mock-linear-and-github) works without an OAuth installation.

## Google Calendar OAuth

Google Calendar uses a separate OAuth client from [Google Sign-In](self-hosting.md#google-sign-in). It requests only `https://www.googleapis.com/auth/calendar.readonly` and doesn't sign anyone into Rigour.

1. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Calendar API**, configure the OAuth consent screen, and add the users who will authorize access as test users if the app is still in Testing.
2. Create a **Web application** OAuth client. Add the exact authorized redirect URI `https://rigour.example.com/api/calendar/oauth/callback` using your `APP_URL` origin (or `http://localhost:3000/api/calendar/oauth/callback` for local development).
3. Set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, and a stable `INTEGRATION_ENCRYPTION_KEY` in your environment. Rigour reads the app credentials through the [OAuth extension hook](extensions.md). By default it connects the consenting user's primary calendar; self-hosted operators can set `GOOGLE_CALENDAR_ID` before connecting to use a specific calendar that user can read.
4. As an admin or owner, open **Settings → Integrations**, select **Connect Google Calendar**, and grant access. Select **Sync calendar** to import the next 14 days. Matched event titles and details are visible to the workspace, so choose a calendar you can share.

Each workspace has its own connection and event cache. Rigour stores access and refresh tokens encrypted and refreshes access automatically. Google refresh tokens for external apps in Testing can expire after seven days; use a published app for ongoing access and follow Google's verification requirements. If access expires or is revoked, select **Reconnect Google Calendar**. **Disconnect Google Calendar** removes the local credentials and synced events; to revoke the provider grant, use your Google Account's third-party access settings.

Without a connection, the default is the demo feed. Set `CALENDAR_SYNC_MODE=live` to require an OAuth connection instead of falling back to the demo, or use `RIGOUR_USE_MOCKS=true` to force the mock adapter. When upgrading from the old `GOOGLE_CALENDAR_ACCESS_TOKEN` setup, remove that variable and connect with OAuth.
