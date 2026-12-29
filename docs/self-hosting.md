# Self-host Rigour

In the default self-hosted mode, Rigour serves one internal workspace. Run it behind HTTPS and a team-only access layer (for example, a VPN or identity-aware proxy). Adding links to Slack, Linear, and GitHub does not require integration credentials; [Slack ingestion](#slack) is optional.

## Production Docker Compose

Use Docker Engine with Docker Compose v2. Run from a checked-out release. The default `docker-compose.yml` is for local development; production uses the separate `compose.production.yml` file.

1. Create a private file named `.env.production` outside version control, with mode `0600`. Use a separate run of `openssl rand -hex 32` for each secret you set.

   ```dotenv
   POSTGRES_PASSWORD=<generated database password>
   DATABASE_URL=postgresql://rigour:<same database password>@postgres:5432/rigour
   APP_URL=https://crm.example.com
   SESSION_SECRET=<another generated secret>
   INTEGRATION_ENCRYPTION_KEY=<another generated secret>
   ```

   If you supply your own password containing URL punctuation, percent-encode it in the URL. `APP_URL` is the canonical public HTTPS origin used in Open Graph metadata. Encryption keys are only needed when storing or reading credentials; see [Security & key rotation](#security--key-rotation) for keyring setup and backup requirements. The optional `RIGOUR_PORT` sets the host loopback port (default: 3000).

2. Start PostgreSQL, apply the versioned migrations with the one-off tools service, then start the app and worker:

   ```sh
   docker compose --env-file .env.production -f compose.production.yml up -d --wait postgres
   docker compose --env-file .env.production -f compose.production.yml run --rm --build tools
   docker compose --env-file .env.production -f compose.production.yml up -d --build --wait app worker
   curl --fail http://127.0.0.1:3000/api/health
   curl --fail --retry 12 --retry-delay 1 http://127.0.0.1:3000/api/ready
   ```

   The [production Compose stack](../compose.production.yml) uses `pgvector/pgvector:0.8.1-pg16`. It waits for the TCP `pg_isready` check before running the tools service, which enables the `vector` extension through [migration 0003](../drizzle/0003_pgvector_context_chunks.sql). Compose checks app liveness; verify readiness separately before routing traffic. PostgreSQL is not published to the host. The app is published on loopback only so a host reverse proxy can reach it.

3. Configure a trusted reverse proxy to terminate TLS for `APP_URL` and forward to `http://127.0.0.1:3000` (or `RIGOUR_PORT`). Preserve the original Host and set `X-Forwarded-Proto: https` at the proxy rather than trusting a client-supplied value. Restrict access to the intended team. Do not expose the app port or PostgreSQL publicly. Open `/signup` over the private HTTPS route to create the first owner; public signup then closes in self-hosted mode. Sign in at `/login` and invite teammates from **Settings → Team**.

### Startup guardrails

With `NODE_ENV=production`, the app and worker refuse to start if `DATABASE_URL` is missing, `RIGOUR_USE_MOCKS=true`, `SESSION_SECRET` is missing, under 32 characters, or a recognized placeholder, or a configured `INTEGRATION_ENCRYPTION_KEY` is not 64 hex characters. Generate `SESSION_SECRET` with `openssl rand -hex 32`; it is a startup requirement, not a signing key for the database-backed sessions. Apply the same production env to the web and worker. Image builds do not require runtime secrets.

### Liveness and readiness probes

Both routes are unauthenticated and return uncached JSON. Run them from the orchestrator or private monitoring network:

| Route             | Use                                                  | Response                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/health` | Liveness: decide whether to restart the web process. | HTTP 200 with `status: "ok"` if the web process can serve the request. It does not query dependencies.                                                                                                                                                 |
| `GET /api/ready`  | Readiness: decide whether to route traffic.          | HTTP 200 with `status: "ok"` only if PostgreSQL answers, pgvector is installed, every migration for this release is recorded, and at least one worker heartbeat is fresh. Otherwise HTTP 503 with `status: "error"` and per-check results in `checks`. |

Readiness reports `checks.database`, `checks.pgvector`, `checks.migrations`, and `checks.worker` without exposing connection errors or credentials. All checks use `DATABASE_URL`. The worker records a heartbeat every 10 seconds using the database clock while both queue lanes can poll successfully. Readiness allows a 30-second gap by default; set `WORKER_HEARTBEAT_MAX_AGE_SECONDS` to an integer of at least 20 to override it. If no worker can poll, readiness fails once the last heartbeat is too old.

### Structured logs

Web startup, configuration failures, readiness failures, and worker lifecycle/polling emit JSON lines with `timestamp`, `level`, `msg`, and relevant context such as `component` or `lane`. Set `LOG_LEVEL` to `debug`, `info` (default), `warn`, or `error` to set the minimum severity. Other application and framework output can still be plain text.

### Database roles and workspace mode

- `DATABASE_URL` is the runtime connection. Migration 0016 creates the non-bypass `rigour_app` role; every workspace transaction sets that role and its workspace locally. For separate credentials, create a non-owner login with no elevated privileges, grant it `rigour_app`, and point this URL at that login. Do not grant this login the migration role.
- `DATABASE_MIGRATION_URL` is the separate connection for migrations and system operations (writing worker heartbeats, default workspace discovery, and hosted webhook routing). For a split setup, point it at the same database with a trusted login such as `rigour_migrator`. Provision that login as the database/schema owner (including ownership of existing objects if upgrading), with permission to create or grant `rigour_app`. Install pgvector as an administrator if the login cannot install it. Hosted routing lookups require the system login to have `BYPASSRLS`; provision that attribute as a database administrator and keep this connection private. If this URL is unset, the system pool and migration CLI use `DATABASE_URL`; the standard single-workspace Compose setup can continue to use its database owner login for both pools.
- `RIGOUR_DEPLOYMENT_MODE` defaults to `self_hosted`, using the Default workspace when none is explicitly selected. Keep this default for ordinary self-hosted setup. In `hosted` mode, browser sign-in scopes requests to the session's workspace and public signup requires [verification email](local-setup.md#hosted-signup-and-verification-email).

### Background worker

Run the worker continuously alongside the web app. Without it, signed Slack events and queued sync requests are accepted but remain pending, and scheduled work does not run. The production Compose stack includes the worker; check it with `docker compose --env-file .env.production -f compose.production.yml logs -f worker`.

For deployments outside Compose, install from the same release (including `tsx` from the dev dependencies), run `npm run db:migrate` once, then supervise `npm run worker` separately from `npm start`. Set `NODE_ENV=production` for both processes and give them the same database, deployment mode, integration and AI configuration, startup secrets, and encryption keys. Put the scheduling settings below on the worker. When using a supervisor, send SIGTERM to the worker process (`node --env-file-if-exists=.env --import tsx src/worker-cli.ts`) and allow the current job time to finish.

The worker renews a two-minute lease while processing. If it stops abruptly, another worker can reclaim the job when the lease expires. Failures back off and move to the dead-letter state after five attempts. Work is at least once: an external request can succeed just before a worker loses its lease. Signed Slack redeliveries are deduplicated by delivery ID before enqueueing. Use **Settings → Integrations** (`/settings/integrations`) to see sync status, the last error, and retry failed Calendar, context, or Slack channel syncs. Failed jobs are retained for diagnosis; access to the queue should be restricted because failed Slack events can contain customer messages.

### Optional demo data

`npm run db:seed` is disabled in production and hosted mode. To try demo data, use a separate [local development database](local-setup.md), never a live CRM. Seeded demo users cannot sign in; use `/signup` to create the first usable account.

## Security & key rotation

Authentication, AI, MCP, and Slack/Linear/GitHub webhook endpoints have per-route, per-client limits over a sliding 60-second window: 20 requests for auth endpoints, 30 for AI endpoints, 60 for MCP, and 120 for webhooks. Password sign-in also allows at most 30 attempts per normalized email in that window, regardless of client IP. A rejected request returns HTTP 429 with `Retry-After` (seconds) and `X-RateLimit-*` headers. Configure the last trusted proxy to overwrite `X-Real-IP` with the verified client IP and strip untrusted forwarding headers. When `X-Real-IP` is absent, Rigour uses the last entry in `X-Forwarded-For`; requests with neither header share a bucket. The counters are in memory and local to each app process. If you run replicas or need a shared quota, enforce one at the edge as well.

Stored integration credentials and AI API keys use AES-256-GCM. Set `INTEGRATION_ENCRYPTION_KEYS` to comma-separated `keyId:64hex` pairs (generate each key with `openssl rand -hex 32`). The first entry is active unless `INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID` selects another. Use a new ID for each new key, and never reuse an ID with different key material. Keep the legacy `INTEGRATION_ENCRYPTION_KEY` configured while any unversioned ciphertext still needs it.

To rotate without interrupting credential reads:

1. Deploy this release to all app and worker processes before enabling keyring writes. For an existing keyring, add the new key to all processes while leaving the old active ID selected. For the first migration from legacy, leave all processes on the legacy key until they run this release, then deploy the same keyring and legacy key everywhere.
2. Select the new ID for writes, keeping both keys available for reads. Finish rolling out the new configuration to all writers before rotating the database; use rolling restarts if your deployment needs uninterrupted service.
3. With the same environment and a database login that can enumerate workspaces and use the runtime role, run `npm run keys:rotate -- --dry-run`, then `npm run keys:rotate`. For Compose, run `docker compose --env-file .env.production -f compose.production.yml run --rm --build tools npm run keys:rotate -- --dry-run` and repeat without `-- --dry-run` to write. The command reports counts, never credentials. If it reports a conflict with a concurrent write or refresh, rerun it.
4. Before removing old keys from the live environment, verify a dry run reports zero pending updates and allow in-flight OAuth connections started with an old key to expire or finish. Store retired keys separately and securely for as long as backup snapshots need them; encrypted data cannot be recovered without its key.

Workspace admins can view the 100 most recent workspace security events in **Settings → Audit** (`/settings/audit`). The core sink appends scoped events to the RLS-protected `audit_logs` table and writes structured JSON to stdout. Events without a trusted workspace (for example, failed sign-ins) go to stdout only. The runtime cannot edit or delete audit rows. Deleting a user clears its actor references, and deleting a workspace removes its audit history. Protect and retain stdout logs and database backups according to your audit requirements.

## Google Sign-In

Optionally, people can sign in with Google (OpenID Connect) as well as with email and password. This uses its own OAuth client and only the `openid`, `email`, and `profile` scopes; it grants no access to [Google Calendar](#google-calendar) and does not use the calendar settings.

1. In the [Google Cloud console](https://console.cloud.google.com/), select or create a project and set up the OAuth consent screen (**Google Auth Platform** → **Branding** and **Audience**). Choose the **Internal** audience if everyone who signs in belongs to your Google Workspace organization. An **External** app in testing mode only admits the test users you list.
2. Under **Google Auth Platform** → **Clients**, create an OAuth client of type **Web application**.
3. Add the authorized redirect URI `https://crm.example.com/api/auth/google/callback`, using your `APP_URL` origin. It must match exactly. For local development, add `http://localhost:3000/api/auth/google/callback`.
4. Add the client's credentials to `.env.production` and rerun the app's `up -d` command:

   ```dotenv
   GOOGLE_SIGNIN_CLIENT_ID=<client id>.apps.googleusercontent.com
   GOOGLE_SIGNIN_CLIENT_SECRET=<client secret>
   ```

With both set, `/login` and `/signup` show **Continue with Google**. The app server must be able to reach `oauth2.googleapis.com` and `www.googleapis.com`.

Who can sign in:

- A Google account is linked to the Rigour account with the same email address on first sign-in, and recognized by its Google ID afterwards. An existing password keeps working. If Google later reports a new address for it, the Rigour account moves to that address at the next Google sign-in, unless another account already uses it.
- First-time sign-in needs an address Google is authoritative for: a `@gmail.com` address or a Google Workspace account. A Google account registered with another provider's address cannot be linked or create an account.
- In `self_hosted` mode, Google can create only the first owner account. Invite everyone else from **Settings → Team**; after accepting with a password, they can use Google.
- In `hosted` mode, a new Google user gets their own workspace. Linking an account whose email was never verified removes its password.
- An account created with Google has no password. Use **Forgot password?** to set one, for example to sign in to Rigour Live.

The flow has been tested against a mock provider only, so verify it with your own OAuth client before relying on it.

## Going live

Calendar, tracker, and indexing integrations start in mock mode or switched off. Update `.env.production`, then rerun the startup command for both `app` and `worker`. Slack, Linear, GitHub, and Google Calendar have only been tested against mocks built from their documentation, so check each one with a test record first.

If you enable webhooks, allow only the enabled event paths below through the reverse proxy's team-only access layer. Keep signup, workspace pages, and the rest of the API private. For Slack, Linear, GitHub App, and Google Calendar OAuth, the user's browser must also be able to reach the OAuth callback after authorization.

| Integration     | How it authenticates                           | To go live                                                                                                                                      | Inbound from the internet |
| --------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Slack           | OAuth (**Add to Slack**) or a pasted bot token | Leave `SLACK_BASE_URL` unset and follow [Slack](#slack)                                                                                         | `/api/slack/events`       |
| Linear          | Webhook secret and workspace OAuth             | Follow [Linear setup](integrations.md#linear); set `TRACKER_SYNC_MODE=live` to write back                                                       | `/api/linear/webhook`     |
| GitHub          | GitHub App, or a repository webhook and token  | Follow [GitHub App setup](integrations.md#github) or the [self-hosted fallback](#linear-and-github); set `TRACKER_SYNC_MODE=live` to write back | `/api/github/webhook`     |
| Google Calendar | Read-only OAuth with offline refresh           | Follow [Google Calendar OAuth](integrations.md#google-calendar-oauth)                                                                           | none                      |
| Docs and repos  | GitHub App or `GITHUB_TOKEN` for repo access   | Set `CONTEXT_INDEX_MODE=live`; see [indexing](#docs-and-repo-context)                                                                           | none                      |

If you tried Slack against the mock, disconnect that workspace and connect the real one.

Then set up what your team uses:

1. **Local AI:** the Compose stack's [Ollama](#ai-providers) is the default. Wait for its models to download, then run **Index all accounts**.
2. **Rigour Live:** [install or build the desktop app](desktop.md) and sign in with your `APP_URL`. Browser sign-in can handle the interactive login, but the app still needs to reach the API directly, including for the code exchange. If your proxy redirects native API requests to a login page, give the app a route it can reach, such as a VPN.
3. **Coding agents:** as a workspace admin or owner, create a token on **Integrations** and [configure MCP](mcp.md). Clients must be able to reach `/api/mcp`.

## Back up, restore, and upgrade

Take encrypted, access-controlled backups on a regular schedule and before every upgrade. Keep backups off-host and retain the deployment config and its credentials separately.

```sh
umask 077
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  pg_dump -U rigour -d rigour -Fc > "rigour-$(date -u +%F).dump"
```

Test restoration into an **empty, isolated** staging database. Install pgvector on the staging server and use a restore role that can enable `vector` if the backup includes it. A single-database dump does not contain cluster roles. If `rigour_app` does not exist on the destination, run this as a database administrator before restoring, so `pg_restore` can replay the access grants:

```sql
CREATE ROLE rigour_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
```

Before starting the restored app, grant `rigour_app` with `SET TRUE` to the runtime login, as a database administrator. With the staging app stopped and its PostgreSQL service running:

```sh
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  pg_restore -U rigour -d rigour --exit-on-error < rigour-YYYY-MM-DD.dump
```

Context search uses the HNSW index with pgvector 0.8 or later, which the Compose image includes; on older versions it compares every embedding in scope instead, which slows down as content grows. The migration that adds the HNSW index on `context_chunks.embedding` blocks writes to that table while it builds, so upgrade during a quiet period if you have indexed a lot of content.

### Moving from `postgres:16-alpine` to pgvector

The Compose files now use a Debian-based pgvector image with the same PostgreSQL major version, so the data volume is reused. Its text sort order differs from Alpine's, so existing text indexes must be rebuilt. Stop the app and take a backup before switching images, then run:

```sh
docker compose --env-file .env.production -f compose.production.yml up -d --wait postgres
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  psql -U rigour -d rigour -c 'REINDEX DATABASE rigour;'
```

Then run the migration and app startup commands above. If you manage PostgreSQL yourself, install pgvector on the server first. The migration role must be allowed to enable `vector` in the Rigour database unless it is already enabled.

For upgrades, stop writes, take a backup, check out the new release, and rerun the migration and app startup commands above. Confirm health, login, and a representative workflow before reopening access. Rollback after an incompatible migration requires restoring the matching database backup, not just restarting the old image. Do not use `down -v` unless you intend to delete the database volume.

When upgrading from before the Use Cases split, the [rename migration](../drizzle/0004_rename_delivery_to_use_cases.sql) preserves the old delivery records and their references as use cases. The [next migration](../drizzle/0005_infrastructure_deployments.sql) creates a new, initially empty Deployments table for infrastructure. Add infrastructure records separately and link them to the use cases they host; older links to delivery records under `/deployments` should now use `/use-cases`. Rehearse the upgrade using the [v2 release checklist](v2-release-checklist.md).

When upgrading to v3, run all pending migrations before starting the new app and worker. [Migration 0015](../drizzle/0015_workspaces_and_composite_fks.sql) places existing tenant data (including API tokens and any saved AI settings) in the **Default** workspace. It makes the earliest user who can sign in an owner and adds the remaining users as members. If all existing users are disabled demo users, it assigns ownership to the earliest one until first-user signup creates an owner who can sign in. No manual data move or token reissue is needed. Users must sign in again after the upgrade from signed cookies to server-backed sessions. Allow time for migrations to update existing rows and validate constraints before reopening access. Rehearse the upgrade using the [v3 release checklist](v3-release-checklist.md).

## Slack

Create the Slack app from the [manifest, scopes, and token rotation guide](integrations.md#slack), set up [integration encryption](#security--key-rotation) and the Slack credentials, connect the workspace on the **Integrations** page, and map each channel, including Slack Connect channels, to an account.

React with `:rigour:` to create an Ask or `:rigour_followup:` to create a Follow-up. Add those as custom emoji in Slack, or set `SLACK_ASK_EMOJI` and `SLACK_FOLLOWUP_EMOJI` to other emoji names.

See [AI providers](#ai-providers) for how ingested message text is embedded.

## `@rigour` bot and briefs

Add the bot events `app_mention` and `message.im`, and enable the **Messages** tab under **App Home**. Existing installations must add the new scopes and reinstall.

The bot answers DMs and `@rigour` mentions through the context agent, only for members of your own workspace whose Slack email matches a Rigour login. Mentions in a mapped channel are scoped to its account. In a mapped channel of your own workspace the answer is a threaded reply that everyone in the channel can read. In Slack Connect and unmapped channels it is sent by DM. Each question is answered on its own, without earlier thread messages, and drafts can only be approved in Rigour.

Briefs open from **Upcoming Calls** in Command Center, and **Send to my Slack DM** sends one on demand. They are built from records without a model. Set `BRIEF_SCHEDULE_ENABLED=true` to send, once each:

- a pre-call brief 15 minutes before a matched call, to attending Rigour users, otherwise the use case or account owner;
- the Monday triage, from 08:00 UTC on Mondays, to every Rigour user.

Scheduled briefs use synced calendar events. The worker also refreshes connected Google Calendars every five minutes.

## Cross-account patterns

`/patterns` groups similar Product Feedback and Blocker asks, leaving out **Won't Do** asks and archived accounts, and lists the themes that reach at least two accounts, largest ARR first. Each shows the affected accounts, their summed ARR (each account once, with a count of those that have none recorded), open asks, and resolved asks with the last activity logged on them, or else their description, as the workaround.

Select **Find patterns** to group now, or set `PATTERN_CLUSTER_INTERVAL_MINUTES` on the worker to regroup on a schedule. The API is `GET /api/patterns` to read and `POST /api/patterns` (JSON body `{}`) to regroup, with a session cookie. Membership changes at the next run; ARR, statuses, and archived accounts are always current. A run covers the 1,000 newest matching asks.

Grouping compares ask titles and descriptions with the [embeddings provider](#ai-providers), local Ollama by default; a hosted provider receives that text. With `mock` or `none`, or when the provider fails, asks are grouped by shared title words instead, and the page says which was used. Themes are suggestions: related asks can be missed, and the similarity thresholds were only checked on a few examples with `nomic-embed-text`.

## Linear and GitHub

Asks link to a Linear issue or GitHub pull request through their external URL. Set the webhook secrets in `.env`; each endpoint rejects deliveries until its secret is set. Both providers must reach your instance from the internet.

- **Linear:** follow [Linear OAuth and webhook setup](integrations.md#linear).
- **GitHub:** follow [GitHub App setup](integrations.md#github). Alternatively, in self-hosted mode, create a repository or organization webhook with the URL `https://your-host/api/github/webhook`, content type `application/json`, the secret in `GITHUB_WEBHOOK_SECRET`, and only the **Pull requests** event.

When a Linear issue moves into a completed state, or a pull request is merged, linked asks on active accounts become Done and get a Milestone activity. Linear completions are limited to the connected Rigour workspace. The activity's author is the Rigour user with the Linear actor's email, otherwise the account's FDE owner. Closing a pull request without merging, canceling an issue, and reopening either one change nothing.

Outbound updates are off by default (`TRACKER_SYNC_MODE="mock"`), which only logs them. With `TRACKER_SYNC_MODE="live"`, changing a linked ask's status in Rigour:

- moves the Linear issue to a matching workflow state, using the workspace's Linear OAuth connection;
- comments the new status on the GitHub issue or pull request using the workspace's GitHub App installation or, without an app, `GITHUB_TOKEN` (a fine-grained token with write access to issues and pull requests). It never closes or merges anything.

A [GitHub App](integrations.md#github) replaces both the repository webhook and `GITHUB_TOKEN`, and limits writes and indexing to the repositories it is installed on.

Anyone who can edit asks can point one at any issue these credentials can write to, so scope them accordingly. Live mode has not been verified against the real services. Failed outbound updates are logged and not retried.

## Google Calendar

**Sync calendar** on the Integrations page reads events for the next 14 days and replaces the stored copy. Rigour does not write to Google Calendar. With live sync and the [brief schedule](#rigour-bot-and-briefs) enabled, Rigour also refreshes the calendar every five minutes; otherwise, sync is manual.

An event is stored when an attendee matches an active account: by a contact's email, otherwise by the account's domain. Rigour users are ignored. If several accounts match, the one with the most matching contacts wins, then the one with the most matching attendees. It links a use case when the account has exactly one in Scoping, Validation, or Building (or only one at all), or when exactly one of them is owned by an attending Rigour user. All-day, canceled, and unmatched events are not stored.

Everyone in the workspace sees matched events, including their titles, so choose a calendar that is safe to share.

See [Google Calendar OAuth](integrations.md#google-calendar-oauth) to connect a live calendar with automatic token refresh. Without a connection, Rigour defaults to a built-in demo feed unless `CALENDAR_SYNC_MODE=live` is set. [Google Sign-In](#google-sign-in) is separate.

## Docs and repo context

An account's **Context** tab indexes, for hybrid search:

- GitHub repositories linked on its use cases or added as sources: the README and up to 50 Markdown files under `docs/`, three levels deep, from the default branch.
- Markdown URLs added as sources (up to 1 MB each).
- Its deployment topology records, including connector endpoints and compliance notes.

**Index now** covers one account; **Index all accounts** on the Integrations page queues indexing for every active one. Set `CONTEXT_INDEX_INTERVAL_MINUTES` on the worker to also index on a schedule (intervals are capped at about 24 days). A source that fails to load keeps its previous copy. Changes to a deployment or use case appear after the next index. Without working embeddings, search is keyword-only.

The default `CONTEXT_INDEX_MODE="mock"` fetches no sources over the network and uses fixtures for external sources. In either mode, indexed text (including deployment topology and compliance notes) and search queries are sent to the [embeddings provider](#ai-providers). Set it to `live` to read the GitHub Contents API and Markdown URLs. With a [GitHub App](integrations.md#github), only repositories included in the workspace's installation can be indexed, even if the repository is public. Without an app, `GITHUB_TOKEN` is optional for public repositories (unauthenticated requests are limited to 60 per hour). Members can add sources, so limit that token to repositories you mean to share; use a fine-grained, read-only token if it is only for indexing. Markdown URLs must be public HTTPS addresses; private network addresses are refused. Live mode has not been verified against GitHub.

## AI providers

Chat and embeddings default to a local [Ollama](https://ollama.com), so no API key is needed and no customer content leaves your server. The production Compose stack runs an `ollama` service that downloads `llama3.2` and `nomic-embed-text` (about 2.3 GB) in the background on first start; the image itself is several gigabytes. Until the download finishes, answers fail and new content is searchable by keyword only. Run **Index all accounts** afterwards to embed it. Follow progress with `docker compose --env-file .env.production -f compose.production.yml logs -f ollama`. Allow at least 8 GB of memory; CPU-only answers can take tens of seconds.

To use other Ollama models, set `LLM_MODEL` or `EMBEDDINGS_MODEL` and list them in `OLLAMA_PULL_MODELS`. To use an Ollama elsewhere, set `OLLAMA_BASE_URL`.

| Setting                               | Values                                  | Default                                              |
| ------------------------------------- | --------------------------------------- | ---------------------------------------------------- |
| `LLM_PROVIDER`                        | `ollama`, `anthropic`, `openai`, `mock` | `ollama`                                             |
| `EMBEDDINGS_PROVIDER`                 | `ollama`, `openai`, `mock`, `none`      | `ollama`, or `openai` if `EMBEDDINGS_API_KEY` is set |
| `LLM_MODEL`, `EMBEDDINGS_MODEL`       | model names for the providers above     | per provider                                         |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | BYOK keys                               | unset                                                |

Anthropic has no embeddings API, so embeddings stay on their own setting. `OPENAI_BASE_URL` points OpenAI chat and embeddings at a compatible API. `EMBEDDINGS_BASE_URL` overrides it for embeddings and is sent only `EMBEDDINGS_API_KEY`.

Workspace owners and admins can override providers, models, and keys for their workspace from the **AI provider** card on the Integrations page without restarting. Saved keys use the [integration encryption configuration](#security--key-rotation) and are never shown again. Choosing an external provider sends requests, potentially including customer content, to that provider.

Embeddings of up to 1536 dimensions are supported. Vectors from different models are never compared. Saving settings that change the active embedding model in the UI triggers a background re-embed of stale chunks. After changing the provider, model, or OpenAI-compatible base URL through environment variables, run **Index all accounts**. Do the same after upgrading an install that already uses `EMBEDDINGS_BASE_URL`. Archived accounts are not re-embedded.
