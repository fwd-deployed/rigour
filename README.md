# Rigour

Rigour is an open-source CRM for Forward Deployed Engineers (FDEs). It aims to give delivery teams one internal workspace to track customer accounts, deployments, contacts, asks, and activities alongside the tools they already use.

**Current status: foundation preview.** You can run the landing page and database health check, apply the PostgreSQL schema, and load demo data. There is no sign-in or CRM record management yet.

Rigour uses Node.js 24, Next.js (App Router), React, TypeScript, Tailwind CSS, PostgreSQL 16, and Drizzle ORM.

## Quick start

With Git, Node.js 24, npm, and Docker with Compose installed:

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

Open [localhost:3000](http://localhost:3000). For more detail, including how to verify the database connection, see [local setup](docs/local-setup.md).

## Documentation

- [Local setup](docs/local-setup.md) — install, run, test, and troubleshoot Rigour.
- [Architecture](docs/architecture.md) — how requests flow and how the data fits together.
- [Contributing](CONTRIBUTING.md) — how to make changes and open a pull request.

## Repository layout

| Path                                 | Purpose                                    |
| ------------------------------------ | ------------------------------------------ |
| [`src/app/`](src/app/)               | Next.js pages, API routes, and styles      |
| [`src/components/`](src/components/) | Landing page components and UI primitives  |
| [`src/db/`](src/db/)                 | Database connection, schema, and demo seed |
| [`drizzle/`](drizzle/)               | Versioned SQL migrations and metadata      |

## License

Rigour is licensed under the [MIT License](LICENSE).
