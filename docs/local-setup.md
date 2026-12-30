# Local setup

## Prerequisites

- Git.
- Node.js 24 and npm. If you use nvm, run `nvm install` and `nvm use` from the repository root to select the version in [`.nvmrc`](../.nvmrc).
- Docker with the Docker Compose plugin (`docker compose`). Start Docker before running the database commands.

## 1. Install dependencies and configure the environment

```sh
git clone https://github.com/fwd-deployed/rigour.git
cd rigour
```

If you use nvm, activate Node.js 24 now with `nvm install` and `nvm use`. Then install dependencies and create your local config:

```sh
npm ci
cp .env.example .env
```

Run the remaining commands from the repository root. Copy [`.env.example`](../.env.example) only on first setup so you don't overwrite local settings. Its `DATABASE_URL` points to the Compose database on `localhost:5432`. The example credentials are for local development only. Keep `.env` out of Git.

Sessions are stored in PostgreSQL, survive app restarts, and expire after seven days. Upgrading from signed session cookies requires signing in again. `SESSION_SECRET` does not sign sessions but is required at [production startup](self-hosting.md#startup-guardrails).

## 2. Start PostgreSQL

```sh
docker compose up -d postgres
docker compose ps postgres
```

Wait until the service shows `healthy`. [`docker-compose.yml`](../docker-compose.yml) uses `pgvector/pgvector:0.8.1-pg16` and binds PostgreSQL's port to the local machine only. The TCP `pg_isready` check waits for PostgreSQL to accept connections; it does not check extensions or migrations. Next.js runs separately on your host. If you point Rigour at another PostgreSQL server, it needs pgvector installed. The migration role must be allowed to enable the `vector` extension in the target database unless it is already enabled.

If your Compose volume was created by the earlier `postgres:16-alpine` image, rebuild its text indexes once after the new container is healthy. The Debian-based image sorts text differently:

```sh
docker compose exec postgres psql -U rigour -d rigour -c 'REINDEX DATABASE rigour;'
```

## 3. Migrate and optionally seed

```sh
npm run db:migrate
# Optional: load demo data into your local development database.
npm run db:seed
```

Migrations apply the checked-in SQL, including [migration 0003](../drizzle/0003_pgvector_context_chunks.sql), which enables `vector` and creates the integration and context tables. The optional seed loads sample accounts, contacts, use cases, infrastructure deployments, asks, and activities into your **local development database**, but does not seed connections or chunks. Rerunning it leaves previously seeded rows unchanged. The demo users can't sign in and don't prevent first-account signup.

## 4. Start and verify the app

**Keep a fresh instance private** (for example, accessible only from localhost) until you finish setup at `/signup`. Anyone who can reach it before then can claim the initial owner account. Invite additional users from **Settings → Team**.

```sh
npm run dev
```

With `DATABASE_URL` configured in your shell or a Next.js environment file such as `.env.local`, this starts Next.js and the background worker together.

1. Open [http://localhost:3000/signup](http://localhost:3000/signup) and create the first workspace account with a new email, name, and password of at least 12 characters. Signup closes after the first usable account is created.
2. Open the [Command Center](http://localhost:3000/). Without a valid session, the workspace redirects to [http://localhost:3000/login](http://localhost:3000/login).
3. Open [http://localhost:3000/api/health](http://localhost:3000/api/health) to verify the web process is serving requests. [http://localhost:3000/api/ready](http://localhost:3000/api/ready) should return HTTP 200 when the database, migrations, and background worker are ready. Neither route requires a session. See [probe details](self-hosting.md#liveness-and-readiness-probes).

Serve production over HTTPS through a trusted reverse proxy that sets `X-Forwarded-Proto` and restricts access to the intended team when self-hosting.

Set `INTEGRATION_ENCRYPTION_KEY` to 64 hex characters (`openssl rand -hex 32`) before storing integration tokens. Connecting Slack needs it; see [Slack setup](self-hosting.md#slack).

### Hosted signup and verification email

Set `RIGOUR_DEPLOYMENT_MODE=hosted` to allow public signup. Each signup creates a workspace, and the owner verifies their email before they can sign in. Set `APP_URL` to your public HTTPS origin in production so verification links use the configured host. Verification links expire after 24 hours; users can request another from signup or after attempting to sign in, at most once per minute. In hosted production, set `EMAIL_PROVIDER` explicitly, preferably to `resend` or `smtp`.

| `EMAIL_PROVIDER`    | Configuration                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `console` (default) | Prints email text and verification links to the server console. Use only for local development.                                                                                                     |
| `resend`            | Set `RESEND_API_KEY` and `EMAIL_FROM` to a sender authorized by Resend.                                                                                                                             |
| `smtp`              | Set `EMAIL_FROM`, `SMTP_HOST` and optionally `SMTP_PORT` (default 587; 465 uses implicit TLS, all other ports require STARTTLS). Set both `SMTP_USER` and `SMTP_PASS` if your relay requires login. |

### Mock Slack

Slack ingestion works locally without a Slack app or credentials. [`mock-slack/`](../mock-slack/) serves the Web API methods Rigour calls and sends signed Events API requests, using payload shapes from [Slack's documentation](https://docs.slack.dev/reference). Add to `.env`:

```bash
SLACK_BASE_URL=http://127.0.0.1:3030
SLACK_SIGNING_SECRET=mock-signing-secret
SLACK_CLIENT_ID=mock-client
SLACK_CLIENT_SECRET=mock-secret
INTEGRATION_ENCRYPTION_KEY=<output of: openssl rand -hex 32>
```

Run `npm run dev` and, in another terminal, `npm run slack:mock`. Then:

1. On **Integrations**, select **Add to Slack** (or paste the bot token `xoxb-mock-0000000000`).
2. Map `#ext-acme` to an account. Its sample thread is synced into the account.
3. Open <http://127.0.0.1:3030> to post or delete messages and add `rigour` or `rigour_followup` reactions. The Ask or Follow-up appears on the account. React as Fiona; reactions from the customer user are ignored.

Set `SLACK_MOCK_TOKEN_ROTATION=true` for the mock to issue rotating tokens. The mock keeps messages in memory, so restarting it resets them. Events go to `APP_URL`, or `http://127.0.0.1:3000` when it is blank. Leave `SLACK_BASE_URL` unset to use Slack itself.

Leave `APP_URL` blank for local development. When deploying, set it to your public origin (for example, `https://crm.example.com`) so link previews can resolve the Open Graph image. For the separate production Compose stack and its environment settings, see [Self-host Rigour](self-hosting.md).

With mock Slack running, its page can mention `@rigour`, send it a DM, and show the DMs it sends. On a fresh local instance, sign up as `fiona@example.test` to match the mock Slack user Fiona and test bot replies and brief delivery. The seeded Maya record is not a login.

### Mock Linear and GitHub

No Linear or GitHub account is needed. Add any secrets of your choosing to `.env`, then restart the app:

```dotenv
LINEAR_WEBHOOK_SECRET="local-linear-secret"
GITHUB_WEBHOOK_SECRET="local-github-secret"
```

Put an issue or pull request URL in an ask's external URL, such as `https://linear.app/acme/issue/ENG-123` or `https://github.com/acme/app/pull/42`. Then replay the matching signed webhook:

```bash
npm run tracker:mock -- https://linear.app/acme/issue/ENG-123
npm run tracker:mock -- https://github.com/acme/app/pull/42 "Add SSO"
```

The ask becomes Done and gets a Milestone activity. Changing that ask's status in Rigour logs the outbound request (`[mock linear]` or `[mock github]`) in the app's terminal. The script posts to `APP_URL`, or `http://127.0.0.1:3000`.

### Mock Google Calendar

No Google account is needed. With the [demo data](#try-the-workspace-with-demo-data) loaded, open **Integrations** and select **Sync calendar**. The built-in feed has upcoming calls with demo contacts, which appear under **Upcoming Calls** in the Command Center. Event times are relative to when you sync.

### Mock docs and repo indexing

With the demo data loaded, open **Northstar Health**, then **Context**. Add `https://github.com/northstar-health/clinical-intake` or `https://docs.northstar.example/runbook.md`, select **Index now**, and search for `PrivateLink`. In mock mode only these two URLs have content; deployment topology is indexed from your own records.

### AI with Ollama

Install [Ollama](https://ollama.com) and run `ollama pull llama3.2 && ollama pull nomic-embed-text`, or use Compose: `docker compose --profile ollama up -d`, which downloads both in the background. Then index an account and use **Ask about this account** on its Context tab. Without a model, set `LLM_PROVIDER="mock"` and `EMBEDDINGS_PROVIDER="mock"`. For Anthropic or OpenAI, see [AI providers](self-hosting.md#ai-providers).

With the mock provider, the agent drafts records for messages that start with "Create", "Add", "Log", "Draft", or "Remind", such as `Create an ask: Rotate the SSO secret`.

## Try the workspace with demo data

After seeding and signing in:

1. Open the [Command Center](http://localhost:3000/) to see triage queues across the workspace. Use the **My Accounts** icon beside **New follow-up** to filter by ownership; your new sign-in user does not own the seeded records. Use the **All** icon to switch back.
2. In [Accounts](http://localhost:3000/accounts), open **Northstar Health** to see its contacts and use cases. Open **Asks** or **Activity** to review requests and log an interaction or complete a follow-up.
3. In [Use Cases](http://localhost:3000/use-cases), switch between the stage board and list, then open a use case to review its go-live target and scoped asks and activity. Use the **Export Status** icon on an account or use case overview to preview, copy, or download its Markdown report.
4. In [Deployments](http://localhost:3000/deployments), filter by deployment type, cloud provider, environment, or status. Open the Northstar production deployment to see its networking stack, private links, and linked use cases.
5. Select **Search** in the workspace sidebar or press **Cmd+K** (macOS) or **Ctrl+K** to find records or select **Log Activity**, **New Ask**, or **New Account**. A confirmation appears after a successful quick-add.
6. Open [Product Feedback](http://localhost:3000/feedback) and use the **Apply filters** icon to narrow the results. Remove individual filters using their chips, then preview, copy, or download the Markdown digest for the current results.
7. Open the account menu from your name and avatar in the sidebar footer. Select **Switch to Night Stone** to leave the default **Mist Parchment** theme. Reload to verify the choice persists. The same menu has **Switch to Mist Parchment** and **Sign Out**.
8. Select **Ask agent** at the top right or press **Cmd+J** (macOS) or **Ctrl+J** to ask a question about the current record or workspace. Try "Create an ask: Review the runbook" and review the draft; it is only saved when you approve it.

## Checks and tests

Run the core checks:

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

Use `npm run format` to apply Prettier formatting. The standard checks don't require PostgreSQL. The database integration suites are skipped unless `DATABASE_URL` is in the test process's environment. To run them, start the local pgvector service and explicitly load `.env`:

```sh
node --env-file=.env node_modules/vitest/vitest.mjs run
```

Use a local role with permission to create databases and enable `vector` within them (the default Compose role can do both). The integration suites connect using `DATABASE_URL` and create disposable databases to test migrations, seeding, and integration context behavior, then drop them. They do not apply migrations or fixtures to the database named in the URL.

The desktop app has [its own checks](desktop.md#tests).

### End-to-end tests

Run the same Playwright workflows as CI against a production build with pgvector installed on PostgreSQL and a local role that can create databases and enable the `vector` extension:

```sh
docker compose up -d --wait postgres
npm run build
npx playwright install chromium
E2E_DATABASE_URL=postgresql://rigour:rigour@127.0.0.1:5432/rigour npm run test:e2e
```

On Linux, use `npx playwright install --with-deps chromium` if system dependencies are missing. The suite starts separate self-hosted (`127.0.0.1:3022`) and hosted (`127.0.0.1:3024`) instances, each with a disposable, migrated database. It seeds the self-hosted database and normally drops both databases at shutdown. It does not alter the database named by the connection URL.

To run only the [theme workflow](../e2e/theme.spec.ts) and its signup prerequisite, use the same setup and `E2E_DATABASE_URL`, but run `npm run test:e2e -- e2e/theme.spec.ts`.

## Stop or reset PostgreSQL

Stop the Next.js dev server with Ctrl+C. To stop PostgreSQL and preserve the database volume, run `docker compose down`. On the next session, run `docker compose up -d postgres`, wait for it to be healthy, apply any new migrations with `npm run db:migrate`, and run `npm run dev`.

To start from an empty **local Compose** database:

```sh
docker compose down -v
docker compose up -d postgres
```

**This deletes all data in the local Compose database volume, including your workspace account.** Once the service is healthy again, rerun `npm run db:migrate` and optionally `npm run db:seed`. Keep the instance private until you've created a new account at `/signup`.

## Troubleshooting

- **Node version mismatch:** Run `node --version`. If you're using nvm, run `nvm use` from the repository root before installing dependencies.
- **Docker daemon unavailable:** Start Docker and run `docker compose ps postgres` again.
- **Port 5432 already in use:** Stop the other local PostgreSQL service or change the Compose host port and update `DATABASE_URL` to match.
- **Not configured:** Check that `.env` is at the repository root and contains `DATABASE_URL`, then restart Next.js.
- **Unavailable / HTTP 503:** Check `docker compose ps postgres` and `docker compose logs postgres`. Verify the host, port, database name, and credentials in `DATABASE_URL`, including any value exported in your shell that could override `.env`.
- **Connected but seed fails:** Make sure `npm run db:migrate` succeeded against the same database. If demo fixtures conflict with local data, use a clean local database rather than deleting records you need.
- **Signup is unavailable:** In self-hosted mode, if an account already exists, use `/login`. For a fresh database, confirm that migrations succeeded.
