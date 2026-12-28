# Integrations

Slack, Linear, Google Calendar, and GitHub App connections need [integration encryption](self-hosting.md#security--key-rotation). Configure the same keyring (or single `INTEGRATION_ENCRYPTION_KEY`) on the web app and worker.

## Slack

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
3. Set `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET` from the app, and `LINEAR_WEBHOOK_SECRET` to its webhook signing secret. The default [OAuth extension](extensions.md) reads the Linear settings from these variables.
4. As a Rigour workspace admin, open **Integrations → Connect Linear** and authorize the app. A Linear organization can be linked to only one Rigour workspace. Reconnect from that workspace if authorization expires or is revoked.

Rigour stores access and refresh tokens encrypted and refreshes expiring tokens automatically. Set `TRACKER_SYNC_MODE=live` to send ask status changes back to Linear with the owning workspace's OAuth credentials. In the default mock mode, outbound changes are just logged.

When a signed Issue webhook reports completion, Rigour uses its `organizationId` to find the connected workspace. Only asks in that workspace are eligible to complete. Events for unknown organizations are ignored. Organization-less deliveries are accepted only in self-hosted mode, where the [local mock command](local-setup.md#mock-linear-and-github) works without an OAuth installation.

## Google Calendar OAuth

Google Calendar uses a separate OAuth client from [Google Sign-In](self-hosting.md#google-sign-in). It requests only `https://www.googleapis.com/auth/calendar.readonly` and doesn't sign anyone into Rigour.

1. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Calendar API**, configure the OAuth consent screen, and add the users who will authorize access as test users if the app is still in Testing.
2. Create a **Web application** OAuth client. Add the exact authorized redirect URI `https://rigour.example.com/api/calendar/oauth/callback` using your `APP_URL` origin (or `http://localhost:3000/api/calendar/oauth/callback` for local development).
3. Set `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET` in your environment. The [OAuth extension hook](extensions.md) reads them. The default is the consenting user's primary calendar; self-hosted operators can set `GOOGLE_CALENDAR_ID` before connecting to use a specific calendar that user can read.
4. As an admin or owner, open **Settings → Integrations**, select **Connect Google Calendar**, and grant access. Select **Sync calendar** to import the next 14 days. Matched event titles and details are visible to the workspace, so choose a calendar you can share.

Each workspace has its own connection and event cache. Rigour stores access and refresh tokens encrypted and refreshes access automatically. Google refresh tokens for external apps in Testing can expire after seven days; use a published app for ongoing access and follow Google's verification requirements. If access expires or is revoked, select **Reconnect Google Calendar**. **Disconnect Google Calendar** removes the local credentials and synced events; to revoke the provider grant, use your Google Account's third-party access settings.

Without a connection, the default is the demo feed. Set `CALENDAR_SYNC_MODE=live` to require an OAuth connection instead of falling back to the demo, or use `RIGOUR_USE_MOCKS=true` to force the mock adapter. When upgrading from the old `GOOGLE_CALENDAR_ACCESS_TOKEN` setup, remove that variable and connect with OAuth.

## GitHub

A GitHub App lets each Rigour workspace choose which repositories Rigour can reach. Without one, a self-hosted install can keep using a repository webhook and `GITHUB_TOKEN` (see [self-hosting](self-hosting.md#linear-and-github)). Hosted deployments should use the app, because a shared token is not limited to one workspace. The app flow has only been tested against [a mock](../mock-github/app.ts), not GitHub.

### Register the app

At **Settings** > **Developer settings** > **GitHub Apps** > **New GitHub App**, replacing `https://rigour.example.com` with your `APP_URL`:

| Setting                                                | Value                                                 |
| ------------------------------------------------------ | ----------------------------------------------------- |
| Callback URL                                           | `https://rigour.example.com/api/github/app/callback`  |
| Request user authorization (OAuth) during installation | On (required: it proves who owns the installation)    |
| Webhook URL                                            | `https://rigour.example.com/api/github/webhook`       |
| Webhook secret                                         | A random value, also set as `GITHUB_WEBHOOK_SECRET`   |
| Subscribe to events                                    | **Pull request**                                      |
| Where can this GitHub App be installed?                | **Any account**, to connect accounts other than yours |

GitHub always sends the `installation` and `installation_repositories` events to an app.

### Permissions

| Permission                | Access         | Used for                                                     |
| ------------------------- | -------------- | ------------------------------------------------------------ |
| Repository: Metadata      | Read-only      | Required by GitHub.                                          |
| Repository: Contents      | Read-only      | Indexing READMEs and `docs/` Markdown.                       |
| Repository: Issues        | Read and write | Commenting ask status on issues.                             |
| Repository: Pull requests | Read and write | Commenting ask status, and pull request webhooks.            |
| Organization: Members     | Read-only      | Checking that the installer is an owner of the organization. |

### Credentials

Generate a private key and a client secret, then set `GITHUB_APP_ID`, `GITHUB_APP_SLUG` (the last part of the app's `github.com/apps/…` URL), `GITHUB_APP_PRIVATE_KEY` (the PEM on one line, with `\n` for line breaks), `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and `GITHUB_WEBHOOK_SECRET`. Rigour reads the app's credentials through the [`oauth` extension hook](extensions.md).

### Connecting a workspace

On the **Integrations** page, a workspace admin selects **Install GitHub App** and chooses the repositories. Rigour links the installation only if the GitHub user who authorizes it owns the account: the user themselves, or an owner of the organization. An installation can be linked to one Rigour workspace. If the app is already installed on the account, uninstall it on GitHub and install it from Rigour.

With the app configured, set `TRACKER_SYNC_MODE=live` for outbound status comments and `CONTEXT_INDEX_MODE=live` for repository indexing. These flags are independent and do not control inbound webhooks.

With a GitHub App:

- In live mode, status comments and repository indexing reach only repositories installed for the workspace, including public ones, using a one-hour token limited to that repository. `GITHUB_TOKEN` is not used.
- A merged pull request completes asks only in the workspace that owns the installation. In self-hosted mode, existing repository webhooks with the same secret keep working; in hosted mode they are ignored.
- Uninstalling the app, removing a repository from it, or selecting **Disconnect** deletes what was indexed through it. Disconnecting does not uninstall the app on GitHub.

Choose repositories that everyone in the workspace may read: any member can add an installed repository as a context source.
