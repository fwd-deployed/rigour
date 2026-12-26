# Architecture

Rigour is a single Next.js application. Next.js serves the workspace, sign-in pages, and APIs; there is no separate backend service. The browser doesn't connect to PostgreSQL directly.

## Request flow

```mermaid
flowchart LR
    Browser["Browser"]
    subgraph Next["Next.js App Router"]
        Home["/ — protected workspace"]
        Access["Sign-in pages and /api/auth routes"]
        Records["Account pages and account/contact APIs"]
        Session["Session and user lookup"]
        Health["GET /api/health — Node.js route"]
        Db["Drizzle ORM + pg connection pool"]
    end
    Postgres[("PostgreSQL 16")]
    Browser -->|GET /| Home
    Browser --> Access
    Browser --> Records
    Home --> Session
    Access --> Session
    Records --> Session
    Records --> Db
    Session --> Db
    Browser -->|"SystemStatus fetches GET /api/health"| Health
    Health -->|"getDb() when DATABASE_URL is set"| Db
    Db -->|SELECT 1| Postgres
```

The [workspace layout](../src/app/%28app%29/layout.tsx) resolves the signed session cookie and looks up the user before rendering `/`, `/accounts`, `/deployments`, or `/feedback`. Requests without a valid session redirect to `/login`. The [auth handlers](../src/lib/auth-handlers.ts) expose `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me`. Signup creates the first usable user only; demo users are excluded from that check.

Signed-in users can search and filter accounts, create or edit them, and manage contacts on the account detail page at `/accounts/[id]`. The authenticated [account](../src/lib/account-handlers.ts) and [contact](../src/lib/contact-handlers.ts) route handlers handle requests under `/api/accounts` and `/api/accounts/[id]/contacts`. Accounts are archived rather than deleted; contact deletion removes the contact row.

The Command Center's client component [`SystemStatus`](../src/components/system-status.tsx) fetches the public health route on mount and when you select **Refresh status**. The [route handler](../src/app/api/health/route.ts) uses [`getDb()`](../src/db/index.ts), which creates a `pg` pool lazily and reuses it within the server process.

| `DATABASE_URL` and probe result | HTTP  | JSON `status` | JSON `database`  |
| ------------------------------- | ----- | ------------- | ---------------- |
| No connection string            | `200` | `ok`          | `not_configured` |
| `SELECT 1` succeeds             | `200` | `ok`          | `connected`      |
| Connection or query fails       | `503` | `error`       | `error`          |

The response is not cached and also includes the app name, package version, and timestamp. The probe does not read any CRM tables, so it can report `connected` before migrations are applied.

## Data model

Accounts are the customer organizations. Deployments are implementation projects, contacts are customer stakeholders, asks track work or feedback, and activities capture events and follow-ups. Users own accounts and deployments and author activities. [`src/db/schema.ts`](../src/db/schema.ts) is the source of truth; the diagram uses SQL names and shows keys and selected domain fields.

```mermaid
erDiagram
    users ||..o{ accounts : owns
    users ||..o{ deployments : owns
    users ||..o{ activities : authors
    accounts ||..o{ deployments : has
    accounts ||..o{ contacts : has
    accounts ||..o{ asks : has
    accounts ||..o{ activities : has
    deployments |o..o{ asks : groups
    deployments |o..o{ activities : groups
    asks |o..o{ activities : has

    users {
        uuid id PK
        text email UK
        text name
    }
    accounts {
        uuid id PK
        text name
        text domain UK "nullable"
        account_tier tier
        account_health health
        uuid fde_owner_id FK
        timestamptz archived_at "nullable"
    }
    deployments {
        uuid id PK
        uuid account_id FK
        uuid fde_owner_id FK
        text title
        deployment_stage stage
        date target_go_live_date
    }
    contacts {
        uuid id PK
        uuid account_id FK
        text name
        contact_persona persona
    }
    asks {
        uuid id PK
        uuid account_id FK
        uuid deployment_id FK "nullable"
        text title
        ask_kind kind
        ask_waiting_on waiting_on
        ask_status status
        ask_priority priority
    }
    activities {
        uuid id PK
        uuid account_id FK
        uuid deployment_id FK "nullable"
        uuid ask_id FK "nullable"
        uuid author_id FK
        activity_kind kind
        timestamptz occurred_at
    }
```

All four account links are required and use `ON DELETE CASCADE`: deleting an account deletes its deployments, contacts, asks, and activities. The optional deployment and ask links use `ON DELETE SET NULL`: deleting a deployment clears `asks.deployment_id` and `activities.deployment_id`, and deleting an ask clears `activities.ask_id`. The required owner and author links to users use `NO ACTION`.

Archiving an account sets `accounts.archived_at` and hides it from active account views and contact routes without deleting the account or triggering a cascade. The account domain is optional and remains unique when set.

| PostgreSQL enum    | Values                                                        |
| ------------------ | ------------------------------------------------------------- |
| `account_tier`     | Enterprise, Mid-Market, Startup                               |
| `account_health`   | Green, Yellow, Red                                            |
| `deployment_stage` | Scoping, Validation, Building, Live, Handover, Paused         |
| `contact_persona`  | Champion, Technical Lead, Exec Sponsor, Operator              |
| `ask_kind`         | Delivery Task, Blocker, Product Feedback, Integration Promise |
| `ask_waiting_on`   | FDE, Customer, Core Product                                   |
| `ask_status`       | Open, In Progress, Blocked, Done, Won't Do                    |
| `ask_priority`     | P0, P1, P2                                                    |
| `activity_kind`    | Call, Slack Decision, Milestone, Note, Follow-up              |

## Schema changes and fixtures

[`drizzle.config.ts`](../drizzle.config.ts) reads `.env` if present, uses `DATABASE_URL` for the connection, and points Drizzle Kit at the TypeScript schema and the [`drizzle/`](../drizzle/) migration directory. `npm run db:migrate` applies checked-in SQL, starting with [`0000_initial.sql`](../drizzle/0000_initial.sql). Migrations are separate from app startup.

[`0001_account_archive.sql`](../drizzle/0001_account_archive.sql) makes account domains optional and adds the archive timestamp.

`npm run db:seed` invokes [`src/db/seed-cli.ts`](../src/db/seed-cli.ts). [`src/db/seed.ts`](../src/db/seed.ts) inserts [demo fixtures](../src/db/seed-data.ts) in foreign-key order in one transaction. The fixtures use stable IDs; inserts skip rows with those IDs, so rerunning the seed does not duplicate or overwrite them. A conflict on a different unique key can still fail and roll back the transaction.

## Code and tests

| Path                                    | Purpose                                               |
| --------------------------------------- | ----------------------------------------------------- |
| [`src/app/`](../src/app/)               | Next.js routes, layout, and global Tailwind styles    |
| [`src/components/`](../src/components/) | Workspace, sign-in, and shared UI                     |
| [`src/db/`](../src/db/)                 | Drizzle client, tables, relations, and seed           |
| [`src/lib/`](../src/lib/)               | Authentication, sessions, health types, and utilities |
| [`drizzle/`](../drizzle/)               | SQL migrations, snapshots, and journal                |
| [`public/`](../public/)                 | Static logos, icons, and Open Graph image             |

Vitest covers authentication, API handlers (health, auth, accounts, and contacts), schema metadata, fixtures, and utilities without PostgreSQL. An [opt-in integration test](../src/db/database.test.ts) exercises the actual migrations, repeatable seeding, and foreign-key deletion behavior in a disposable PostgreSQL database. See [Local setup](local-setup.md#checks-and-tests) for both test commands.

## Current scope and direction

Today Rigour supports first-account signup, sign-in, account and contact management, a public health API, and local demo fixtures. Deployments and Product Feedback are placeholder views. The planned v1 is a single-workspace internal CRM with deployment management, ask triage, follow-ups, and status and feedback exports. Slack, Linear, and GitHub are link-outs rather than synced integrations. A customer portal and AI are out of scope for v1.
