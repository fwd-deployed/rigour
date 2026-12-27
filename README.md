<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme-banners/rigour-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/readme-banners/rigour-banner-light.svg">
  <img alt="Rigour — Open-source CRM for Forward Deployed Engineers" src="docs/brand/readme-banners/rigour-banner-light.svg">
</picture>

# Rigour

Rigour is an open-source CRM for Forward Deployed Engineers (FDEs). It aims to give delivery teams one internal workspace to track customer accounts, deployments, contacts, asks, and activities alongside the tools they already use.

Rigour includes a Command Center for triage, account and deployment workflows, Cmd+K search and quick-add, Product Feedback, and Markdown exports.

Rigour uses Node.js 24, Next.js (App Router), React, TypeScript, Tailwind CSS, PostgreSQL 16 with [pgvector](https://github.com/pgvector/pgvector), and Drizzle ORM.

## Quick start

With Git, Node.js 24, npm, and Docker with Compose installed:

**Keep a fresh instance private** (for example, accessible only from localhost) until you finish setup at `/signup`. Anyone who can reach it before then can claim its only sign-in account.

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

Open [localhost:3000/signup](http://localhost:3000/signup) to create the first workspace account, then use [localhost:3000/login](http://localhost:3000/login) to sign in on subsequent visits. See [local setup](docs/local-setup.md) for session configuration and database verification.

## Documentation

- [Local setup](docs/local-setup.md) — install, run, test, and troubleshoot Rigour.
- [Architecture](docs/architecture.md) — how requests flow and how the data fits together.
- [Contributing](CONTRIBUTING.md) — how to make changes and open a pull request.
- [Self-hosting](docs/self-hosting.md) — deploy and operate Rigour in production.
- [v1 release checklist](docs/v1-release-checklist.md) — verify workflows and release readiness.

## Repository layout

| Path                                 | Purpose                                            |
| ------------------------------------ | -------------------------------------------------- |
| [`src/app/`](src/app/)               | Next.js pages, API routes, and styles              |
| [`src/components/`](src/components/) | Workspace, sign-in, and shared UI                  |
| [`src/db/`](src/db/)                 | Database connection, schema, and demo seed         |
| [`drizzle/`](drizzle/)               | Versioned SQL migrations and metadata              |
| [`public/`](public/)                 | Static brand assets, icons, and link preview image |

## End-to-end tests

Run the Playwright workflows against a production build with a local PostgreSQL role that can create databases:

```sh
docker compose up -d --wait postgres
npm run build
npx playwright install chromium
E2E_DATABASE_URL=postgresql://rigour:rigour@127.0.0.1:5432/rigour npm run test:e2e
```

On Linux, use `npx playwright install --with-deps chromium` if system dependencies are missing. The suite starts its own server at `127.0.0.1:3022` and migrates, seeds, and normally drops a randomly named test database. It does not alter the database named by the connection URL.

## License

Rigour is licensed under the [MIT License](LICENSE).
