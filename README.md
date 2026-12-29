<picture>
  <source media="(prefers-color-scheme: dark)" type="image/svg+xml" srcset="docs/brand/readme-banners/rigour-banner-dark.svg">
  <source media="(prefers-color-scheme: dark)" type="image/png" srcset="docs/brand/readme-banners/rigour-banner-dark.png">
  <source media="(prefers-color-scheme: light)" type="image/svg+xml" srcset="docs/brand/readme-banners/rigour-banner-light.svg">
  <img alt="Rigour — Open-source CRM for Forward Deployed Engineers" src="docs/brand/readme-banners/rigour-banner-light.png">
</picture>

# Rigour

Rigour is an open-source CRM for Forward Deployed Engineers (FDEs). It gives delivery teams one internal workspace to track customer accounts, use cases, contacts, asks, and activities alongside the tools they already use.

## What you can do

- **Search technical context**: [index repository docs, Markdown, and deployment topology](docs/self-hosting.md#docs-and-repo-context) per account.
- **See upcoming customer calls**: [sync a calendar](docs/self-hosting.md#google-calendar) to match meetings to accounts, use cases, and contacts.
- **Triage work in the Command Center** (`/`): review open follow-ups, blockers, quiet accounts, and go-live targets for use cases in Scoping, Validation, or Building. Switch between **All** and **My Accounts**, and complete follow-ups or mark blockers done from the dashboard.
- **Manage accounts and contacts** (`/accounts`): search and filter accounts, track health and ownership, add customer contacts, and archive accounts without deleting their history.
- **Manage use cases** (`/use-cases`): kick off a project, switch between stage board and list views, and track go-live dates, success criteria, promised integrations, and compliance notes.
- **Track infrastructure deployments** (`/deployments`): document cloud and region, network topology, connectors and private links, and which use cases run on each environment.
- **Track asks and activity**: use the Asks and Activity tabs on account and use case detail pages to track delivery work, blockers, feedback, and integration promises, log what happened, and complete follow-ups.
- **Search or add records from anywhere in the signed-in workspace**: select **Search** in the sidebar or press Cmd+K (macOS) or Ctrl+K to find accounts, use cases, deployments, contacts, and asks, or to log an activity, create an ask, or add an account.
- **Turn field feedback into a product digest** (`/feedback`): filter Product Feedback asks by account, theme, status, priority, or issue-link status, then copy or download a Markdown digest.
- **Spot cross-account patterns** (`/patterns`): [group similar Product Feedback and Blocker asks](docs/self-hosting.md#cross-account-patterns) with the ARR and accounts behind each theme, and past workarounds.
- **Ask and act with the context agent** (Cmd+J / Ctrl+J): cited answers, and drafts that are only saved when you approve them. It runs on [local Ollama by default](docs/self-hosting.md#ai-providers).
- **Get help on calls** with [Rigour Live](docs/desktop.md): transcription, context cards, quick questions, and closeout drafts to approve.
- **Draft a closeout from an existing transcript** in the [web app](docs/web-call-closeouts.md), without running Rigour Live.
- **Work from your coding agent** over [MCP](docs/mcp.md).
- **Share account or use case status**: select **Export Status** on a detail page to preview, copy, or download a Markdown report.

Slack channels can optionally be [ingested into accounts](docs/self-hosting.md#slack), with emoji reactions that create asks and follow-ups. An ask that links to a Linear issue or GitHub pull request is [marked Done when that work completes](docs/self-hosting.md#linear-and-github).

The account **Context** tab uses [hybrid context search](docs/architecture.md#integration-context) for indexed Slack threads, docs, deployment topology, and optionally approved call summaries. The context agent combines indexed text with current CRM records. The command palette searches CRM records, not indexed text.

Rigour uses Node.js 24, Next.js (App Router), React, TypeScript, Tailwind CSS, PostgreSQL 16 with [pgvector](https://github.com/pgvector/pgvector), and Drizzle ORM. The app pairs Rigour’s 01 Loop visual identity with two Old School RuneScape-inspired themes: **Mist Parchment** (Light, the default) and **Night Stone** (Dark). Open the account menu in the sidebar footer to switch themes. Rigour remembers the choice in a browser cookie.

## Quick start

### Hosted

Open your hosted Rigour instance and go to `/signup`. Create a workspace with your work email, verify your address, then sign in at `/login`. If you were invited to an existing workspace, follow the invitation link instead. No local installation is needed.

### Self-Hosted

For production, follow the [Docker Compose deployment guide](docs/self-hosting.md#production-docker-compose) to configure secrets, apply migrations, and start and verify the web app and worker. Keep the instance private until you create the first owner at `/signup`.

For a local trial, run the open-source app with PostgreSQL on your own machine.

With Git, Node.js 24, npm, and Docker with Compose installed:

**Keep a fresh instance private** (for example, accessible only from localhost) until you finish setup at `/signup`. Anyone who can reach it before then can claim the initial owner account. After setup, invite teammates from **Settings → Team**.

```sh
git clone https://github.com/fwd-deployed/rigour.git
cd rigour
npm ci
cp .env.example .env
docker compose up -d postgres
docker compose ps postgres
# Wait for PostgreSQL to show "healthy" before continuing.
npm run db:migrate
# Optional: npm run db:seed
npm run dev
```

Open [localhost:3000/signup](http://localhost:3000/signup) to create the workspace owner, then use [localhost:3000/login](http://localhost:3000/login) on subsequent visits. The app and worker run on your host. Press `Cmd+J` / `Ctrl+J` for the [context agent](docs/architecture.md#context-agent). AI answers and embeddings use a local [Ollama](docs/local-setup.md#ai-with-ollama) by default, with no API keys. See [local setup](docs/local-setup.md) for a demo walkthrough or [self-hosting](docs/self-hosting.md) for the separate production Compose stack.

## Documentation

- [Local setup](docs/local-setup.md) — install, run, test, and troubleshoot Rigour.
- [Rigour Live](docs/desktop.md) — the macOS desktop companion for calls.
- [Web Call Closeouts](docs/web-call-closeouts.md) — paste or upload a transcript and approve the extracted drafts.
- [Integrations](docs/integrations.md) — connect Slack, Linear, Google Calendar, and GitHub.
- [MCP server](docs/mcp.md) — use Rigour from Cursor, Claude Code, and Devin.
- [Going live](docs/self-hosting.md#going-live) — replace the mocked integrations with real ones.
- [v3 release checklist](docs/v3-release-checklist.md) — verify workspace upgrades, access, integrations, and release readiness.
- [Extensions](docs/extensions.md) — how hosted distributions plug into the open-source app.
- [Architecture](docs/architecture.md) — how requests flow and how the data fits together.
- [Contributing](CONTRIBUTING.md) — how to make changes and open a pull request.
- [Self-hosting](docs/self-hosting.md) — deploy and operate Rigour in production.

## Repository layout

| Path                                 | Purpose                                             |
| ------------------------------------ | --------------------------------------------------- |
| [`apps/desktop/`](apps/desktop/)     | Rigour Live, the Tauri desktop app                  |
| [`src/app/`](src/app/)               | Next.js pages, API routes, and styles               |
| [`src/components/`](src/components/) | Workspace, sign-in, and shared UI                   |
| [`src/db/`](src/db/)                 | Database connection, schema, and demo seed          |
| [`src/lib/`](src/lib/)               | Sessions, record queries and mutations, and exports |
| [`drizzle/`](drizzle/)               | Versioned SQL migrations and metadata               |
| [`e2e/`](e2e/)                       | Playwright workspace workflows                      |
| [`mcp/`](mcp/)                       | stdio entry point for the MCP server                |
| [`public/`](public/)                 | Static brand assets, icons, and link preview image  |

## End-to-end tests

Run the Playwright workflows against a production build with pgvector installed on PostgreSQL and a local role that can create databases and enable the `vector` extension:

```sh
docker compose up -d --wait postgres
npm run build
npx playwright install chromium
E2E_DATABASE_URL=postgresql://rigour:rigour@127.0.0.1:5432/rigour npm run test:e2e
```

On Linux, use `npx playwright install --with-deps chromium` if system dependencies are missing. The suite starts separate self-hosted (`127.0.0.1:3022`) and hosted (`127.0.0.1:3024`) instances, each with a disposable, migrated database. It seeds the self-hosted database and normally drops both databases at shutdown. It does not alter the database named by the connection URL.

The [theme workflow](e2e/theme.spec.ts) checks both theme switches, reload persistence, and the Command Center follow-up dialog at a mobile viewport.

## License

Rigour is licensed under the [MIT License](LICENSE).
