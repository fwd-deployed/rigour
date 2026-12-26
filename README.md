<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme-banners/rigour-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/readme-banners/rigour-banner-light.svg">
  <img alt="Rigour — Open-source CRM for Forward Deployed Engineers" src="docs/brand/readme-banners/rigour-banner-light.svg">
</picture>

# Rigour

Rigour is an open-source CRM for Forward Deployed Engineers. The v1 plan is an internal, single-workspace tool for managing accounts, deployments, contacts, asks, and activities. Slack, Linear, and GitHub are link-outs only; there is no customer portal or AI in v1.

This foundation preview includes a single-workspace sign-in, the workspace shell, and a PostgreSQL domain schema with sample data for local development. CRM workflows are not yet included.

## Run locally

Install Node.js 24 (or run `nvm use`) and Docker with Docker Compose. From the repository root, on the first run:

```sh
docker compose up -d --wait && cp .env.example .env && npm install && npm run db:migrate && npm run dev
```

Open [localhost:3000](http://localhost:3000). The public [health endpoint](http://localhost:3000/api/health) checks PostgreSQL when `DATABASE_URL` is configured. A configured database that fails the check produces HTTP 503.

On subsequent runs, use `docker compose up -d && npm run dev`. Stop Postgres with `docker compose down`; the named volume preserves its data. The example credentials are for local development only.

### Database setup

With PostgreSQL running and `.env` configured, apply the checked-in migrations and optionally load demo records:

```sh
npm run db:migrate
npm run db:seed
```

Run the seed only against a development database. It inserts sample records with stable IDs and leaves existing fixture rows unchanged on reruns. Demo users are not sign-in accounts. When changing the schema, use `npm run db:generate -- --name <migration-name>` to generate the next migration.

### First sign-in

Open `/signup` to create the first workspace account, then use `/login` thereafter. Public signup closes after the first usable account is created, even if demo rows were seeded first. Do initial setup on a private connection before exposing a new instance.

Production requires a unique random `SESSION_SECRET` of at least 32 bytes (generate it with `openssl rand -hex 32`). Store it outside Git. Local development can use a randomly generated, process-local secret; those sessions expire on app restart. Serve production over HTTPS through a trusted reverse proxy that sets `X-Forwarded-Proto` and restricts access to the intended team. Set `APP_URL` to the public origin (for example, `https://crm.example.com`) so link previews load the Open Graph image from it.

## Architecture

- `src/app/`: Next.js App Router pages, Tailwind theme, and health endpoint.
- `src/components/`: landing-page UI and shadcn-compatible primitives.
- `src/db/`: Drizzle connection, relational schema, and demo seed.
- `drizzle/`: versioned SQL migrations and Drizzle metadata.

## Checks

Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build`. These commands also run in GitHub Actions. Unit tests and production builds do not require a database.

To include the PostgreSQL integration test locally, run `node --env-file=.env node_modules/vitest/vitest.mjs run`. Use a local role with permission to create databases; the test creates and removes a disposable database instead of modifying the one named in `DATABASE_URL`.

Rigour is licensed under the [MIT License](LICENSE).
