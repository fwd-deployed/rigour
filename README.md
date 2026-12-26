# Rigour

Rigour is an open-source CRM for Forward Deployed Engineers. The v1 plan is an internal, single-workspace tool for managing accounts, deployments, contacts, asks, and activities. Slack, Linear, and GitHub are link-outs only; there is no customer portal or AI in v1.

This foundation preview includes the Next.js app, a project status page, a PostgreSQL development container, and Drizzle tooling. The domain schema, seed data, and authentication are not yet included.

## Run locally

Install Node.js 24 (or run `nvm use`) and Docker with Docker Compose. From the repository root, on the first run:

```sh
docker compose up -d && cp .env.example .env && npm install && npm run dev
```

Open [localhost:3000](http://localhost:3000). The [health endpoint](http://localhost:3000/api/health) checks PostgreSQL when `DATABASE_URL` is configured. With no connection string, the app still runs and shows **Not configured**. A configured database that fails the check produces HTTP 503.

On subsequent runs, use `docker compose up -d && npm run dev`. Stop Postgres with `docker compose down`; the named volume preserves its data. The example credentials are for local development only.

## Architecture

- `src/app/`: Next.js App Router pages, Tailwind theme, and health endpoint.
- `src/components/`: landing-page UI and shadcn-compatible primitives.
- `src/db/`: lazy PostgreSQL connection via Drizzle and the domain schema entry point.
- `drizzle/`: reserved for checked-in migrations. The first schema and migrations land in PR 2.

## Checks

Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build`. These commands also run in GitHub Actions. Unit tests and production builds do not require a database.

Rigour is licensed under the [MIT License](LICENSE).
