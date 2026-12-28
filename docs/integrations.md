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
