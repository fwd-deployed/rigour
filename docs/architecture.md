# Architecture

Rigour is a single Next.js application. Next.js serves the workspace, sign-in pages, and APIs; there is no separate backend service. The browser doesn't connect to PostgreSQL directly.

## Request flow

```mermaid
flowchart LR
    Browser["Browser: workspace UI and command palette"]
    subgraph Next["Next.js App Router"]
        Pages["Protected pages: Command Center, Accounts, Deployments, Product Feedback"]
        Access["Signup, login, and auth routes"]
        Api["Protected record and search APIs"]
        Export["Status export server action"]
        Theme["Root layout: server-rendered theme"]
        Session["Session verification and user lookup"]
        Queries["Record stores and read models"]
        Health["GET /api/health — Node.js route"]
        Db["Drizzle ORM and pg connection pool"]
        subgraph Context["Server-side integration groundwork (no workspace route)"]
            Connections["Integration store"]
            Tokens["Token encryption"]
            Search["Hybrid context search"]
        end
    end
    Postgres[("PostgreSQL 16 + pgvector")]
    Browser --> Access
    Browser --> Pages
    Browser -->|"rigour-theme preference cookie"| Theme
    Theme -->|"Initial HTML class"| Browser
    Browser -->|"Search, create, update, delete"| Api
    Browser -->|"Export Status"| Export
    Browser -->|"SystemStatus"| Health
    Access --> Session
    Access --> Db
    Pages --> Session
    Api --> Session
    Export --> Session
    Pages --> Queries
    Api --> Queries
    Export --> Queries
    Session --> Db
    Queries --> Db
    Connections -->|"Encrypt and decrypt tokens"| Tokens
    Connections -->|"Credentials and sync cursors"| Db
    Search -->|"Vector distance and full-text ranking"| Db
    Health -->|"getDb() when DATABASE_URL is set"| Db
    Db -->|"Application queries and SELECT 1 health probe"| Postgres
```

The [workspace layout](../src/app/%28app%29/layout.tsx) uses the signed session cookie to look up the user. Requests without a valid session redirect to `/login`. The [auth handlers](../src/lib/auth-handlers.ts) expose `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me`. Signup creates the first usable user only; demo users are excluded from that check.

| Workspace route                     | Responsibility                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                 | The [Command Center](../src/lib/command-center.ts) reads open follow-ups, unresolved blockers, quiet accounts with active deployments, and go-live targets for deployments in Scoping, Validation, or Building. `?scope=mine` filters by FDE ownership. Completing a follow-up or resolving a blocker updates the underlying record via its API. |
| `/accounts`, `/accounts/[id]`       | Search and filter accounts, manage account details and contacts, and view related deployments. Account detail has Overview, Asks, and Activity tabs.                                                                                                                                                                                             |
| `/deployments`, `/deployments/[id]` | Browse the stage board or list, create a deployment, and manage its details. Deployment detail has Overview, Asks, and Activity tabs; its asks and activities are scoped to that deployment.                                                                                                                                                     |
| `/feedback`                         | [Product Feedback](../src/lib/feedback.ts) reads Product Feedback asks on active accounts, applies the selected filters, and generates a Markdown digest from those results. Feedback is not a separate table or a tracker sync.                                                                                                                 |

The workspace shell has a [sidebar](../src/components/workspace-sidebar.tsx) with pixel icons and an active section highlight, and a [top bar](../src/components/workspace-topbar.tsx) showing the `Workspace > section` breadcrumb. The [sidebar footer](../src/components/sidebar-account.tsx) houses the theme switch and avatar menu; the menu also offers a theme switch and **Sign Out**. Some secondary actions, such as triage scope and status export, use icon buttons or links with tooltips and accessible names.

Select **Search** in the sidebar or press Cmd+K or Ctrl+K to open the [command palette](../src/components/command-palette/command-palette.tsx). Results from the search API link to account, deployment, contact, and ask records. Quick-add actions use the same record APIs as the detail views.

Accounts, Deployments, and Product Feedback share a [filter toolbar](../src/components/filter-toolbar.tsx). It stores search and filter selections in the URL query string and shows removable chips for active selections.

### Record and search APIs

These [route handlers](../src/app/api/) check the session independently of the workspace layout. Server-rendered pages query the stores directly rather than making requests to their own APIs.

| Path                                          | Methods            |
| --------------------------------------------- | ------------------ |
| `/api/accounts`, `/api/deployments`           | GET, POST          |
| `/api/accounts/[id]`, `/api/deployments/[id]` | GET, PATCH, DELETE |
| `/api/accounts/[id]/contacts`                 | GET, POST          |
| `/api/accounts/[id]/contacts/[contactId]`     | PATCH, DELETE      |
| `/api/asks`, `/api/activities`                | GET, POST          |
| `/api/asks/[id]`, `/api/activities/[id]`      | PATCH, DELETE      |
| `/api/search?q=...`                           | GET                |

Account DELETE archives rather than deleting the row. Activity entries can link to a deployment and an ask, and only Follow-up entries can have a due date or be marked complete.

### Markdown exports

**Export Status** on an account or deployment overview calls the authenticated [status export server action](../src/lib/status-export-action.ts), not a public export API. It reads the selected record, scoped asks, open follow-ups, and the five most recent activity entries. The account report also includes its deployments. Both status reports and the feedback digest can be previewed, copied, or downloaded as `.md` in the browser.

### Health check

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
    accounts ||..o{ context_chunks : has
    deployments |o..o{ context_chunks : groups
    integration_connections |o..o{ context_chunks : supplies

    users {
        uuid id PK
        text email UK
        text name
    }
    accounts {
        uuid id PK
        text name
        text domain UK "nullable"
        text industry "nullable"
        account_tier tier
        account_health health
        uuid fde_owner_id FK
        timestamptz last_activity_at "nullable"
        timestamptz archived_at "nullable"
    }
    deployments {
        uuid id PK
        uuid account_id FK
        uuid fde_owner_id FK
        text title
        deployment_stage stage
        date target_go_live_date "nullable"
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
        text[] tags
    }
    activities {
        uuid id PK
        uuid account_id FK
        uuid deployment_id FK "nullable"
        uuid ask_id FK "nullable"
        uuid author_id FK
        activity_kind kind
        timestamptz occurred_at
        timestamptz due_at "nullable"
        timestamptz completed_at "nullable"
    }
    integration_connections {
        uuid id PK
        text provider
        text external_account_id
        integration_auth_type auth_type
        text access_token_encrypted
        text refresh_token_encrypted "nullable"
        timestamptz token_expires_at "nullable"
        text[] scopes
        jsonb sync_cursors
        timestamptz last_synced_at "nullable"
    }
    context_chunks {
        uuid id PK
        uuid account_id FK
        uuid deployment_id FK "nullable"
        uuid connection_id FK "nullable"
        text source
        text source_id
        text source_url "nullable"
        integer chunk_index
        text content
        vector embedding "1536 dimensions, required"
        tsvector search_vector "generated English full-text vector"
    }
```

All five account links are required and use `ON DELETE CASCADE`: deleting an account deletes its deployments, contacts, asks, activities, and context chunks. The optional deployment and ask links use `ON DELETE SET NULL`: deleting a deployment clears `asks.deployment_id` and `activities.deployment_id`, and deleting an ask clears `activities.ask_id`. `context_chunks.deployment_id` and `context_chunks.connection_id` follow the same rule. The required owner and author links to users use `NO ACTION`.

Archiving an account sets `accounts.archived_at` and excludes it and its related records from workspace views without triggering a cascade. The account domain is optional and remains unique when set. Logging activity advances the account's `last_activity_at` when the new entry is more recent.

Moving a deployment to another account reassigns its linked asks, activities, and context chunks to the destination account in the same transaction. Records linked only to the original account stay there.

| PostgreSQL enum         | Values                                                        |
| ----------------------- | ------------------------------------------------------------- |
| `account_tier`          | Enterprise, Mid-Market, Startup                               |
| `account_health`        | Green, Yellow, Red                                            |
| `deployment_stage`      | Scoping, Validation, Building, Live, Handover, Paused         |
| `contact_persona`       | Champion, Technical Lead, Exec Sponsor, Operator              |
| `ask_kind`              | Delivery Task, Blocker, Product Feedback, Integration Promise |
| `ask_waiting_on`        | FDE, Customer, Core Product                                   |
| `ask_status`            | Open, In Progress, Blocked, Done, Won't Do                    |
| `ask_priority`          | P0, P1, P2                                                    |
| `activity_kind`         | Call, Slack Decision, Milestone, Note, Follow-up              |
| `integration_auth_type` | oauth, api_token                                              |

## Integration context

An `integration_connections` row is workspace-wide, not tied to a CRM account, and unique by `(provider, external_account_id)`. [`integration-store.ts`](../src/lib/integration-store.ts) stores OAuth and API access tokens and optional refresh tokens encrypted with AES-256-GCM ([`token-encryption.ts`](../src/lib/token-encryption.ts)) and records named sync cursors per connection.

Each `context_chunks` row holds source metadata, text, and a required 1536-dimensional embedding. [`context-search.ts`](../src/lib/context-search.ts) takes query text and a caller-supplied embedding. It searches one non-archived account, optionally narrowed to one deployment. It ranks up to 50 candidates each by exact pgvector cosine distance and PostgreSQL English full-text relevance, then combines the rankings with reciprocal rank fusion (10 results by default). The generated `search_vector` column has a GIN index; there is no approximate vector index.

Nothing ingests content or generates embeddings yet. The workspace command palette uses the separate CRM record search, not the hybrid context helper.

## Schema changes and fixtures

[`drizzle.config.ts`](../drizzle.config.ts) reads `.env` if present, uses `DATABASE_URL` for the connection, and points Drizzle Kit at the TypeScript schema and the [`drizzle/`](../drizzle/) migration directory. `npm run db:migrate` applies checked-in SQL, starting with [`0000_initial.sql`](../drizzle/0000_initial.sql). Migrations are separate from app startup.

[`0001_account_archive.sql`](../drizzle/0001_account_archive.sql) makes account domains optional and adds the archive timestamp. [`0002_account_industry.sql`](../drizzle/0002_account_industry.sql) adds an optional industry.

[`0003_pgvector_context_chunks.sql`](../drizzle/0003_pgvector_context_chunks.sql) enables the `vector` extension and creates the integration connection and context chunk tables.

`npm run db:seed` invokes [`src/db/seed-cli.ts`](../src/db/seed-cli.ts). [`src/db/seed.ts`](../src/db/seed.ts) inserts [demo fixtures](../src/db/seed-data.ts) in foreign-key order in one transaction. The fixtures use stable IDs; inserts skip rows with those IDs, so rerunning the seed does not duplicate or overwrite them. A conflict on a different unique key can still fail and roll back the transaction.

## Code and tests

| Path                                    | Purpose                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------- |
| [`src/app/`](../src/app/)               | Next.js routes, layout, and global Tailwind styles                        |
| [`src/components/`](../src/components/) | Workspace, sign-in, and shared UI                                         |
| [`src/db/`](../src/db/)                 | Drizzle client, tables, relations, and seed                               |
| [`src/lib/`](../src/lib/)               | Sessions, validation, record stores, read models, and Markdown generators |
| [`drizzle/`](../drizzle/)               | SQL migrations, snapshots, and journal                                    |
| [`public/`](../public/)                 | Static logos, icons, and Open Graph image                                 |

Vitest covers authentication, record API handlers, health, search helpers, feedback filters and Markdown, status Markdown, schema metadata, token encryption, and seed fixtures without PostgreSQL. The [database suite](../src/db/database.test.ts) exercises migrations, repeatable seeding, and foreign-key deletion behavior. The [integration context suite](../src/db/context.test.ts) covers encrypted credentials, sync cursors, hybrid ranking and scoping, and chunk reassignment when a deployment moves. Both suites use disposable PostgreSQL databases with pgvector. See [Local setup](local-setup.md#checks-and-tests) for both test commands.

[Playwright](../playwright.config.ts) runs Chromium workflows against a production Next.js build. Its [test server](../e2e/start-server.ts) migrates and seeds a separate database and drops it at shutdown. The [browser tests](../e2e/) cover first-user signup, triage, linked delivery records, command palette search and quick-add, [feedback filters and status exports](../e2e/exports.spec.ts), and responsive layouts. The [theme test](../e2e/theme.spec.ts) checks reload persistence, both theme controls, no horizontal overflow in Night Stone, and the Command Center follow-up dialog at a mobile viewport.

## Deployment

For [local development](local-setup.md), PostgreSQL runs in Docker Compose and Next.js runs directly on the host. The [production Compose stack](../compose.production.yml) runs both in containers. The app's port is published only on loopback for a trusted HTTPS reverse proxy, and PostgreSQL has no published host port. Run the one-off `tools` service to apply migrations before starting the app. See [Self-host Rigour](self-hosting.md) for setup and operations.

```mermaid
flowchart LR
    Team["Team browser"] -->|"HTTPS"| Proxy["Trusted reverse proxy"]
    Proxy -->|"Loopback host port"| App
    subgraph Production["Production Docker Compose"]
        App["Next.js app"]
        Tools["One-off migration service"]
        Data[("PostgreSQL 16 + pgvector")]
        App -->|"Application queries"| Data
        Tools -->|"Drizzle migrations enable vector"| Data
    end
```

## Branding and scope

The 01 Loop identity lives in the [shared logo component](../src/components/brand.tsx), [static brand assets](../public/brand/), [global styles](../src/app/globals.css), and [README banners](brand/readme-banners/). The app's Old School RuneScape-inspired themes, Mist Parchment (Light) and Night Stone (Dark), share typography and use separate surface and accent tokens in the global styles. The logo swaps with the app theme.

[`theme.ts`](../src/lib/theme.ts) defines the theme names and the `rigour-theme` cookie. [`theme-server.ts`](../src/lib/theme-server.ts) reads the cookie on the server and defaults to Light unless its value is `dark`. The [root layout](../src/app/layout.tsx) sets the initial `dark` class on `<html>` when needed, so the preference takes effect before hydration. The workspace layout initializes the sidebar switch with the same preference. Switching themes updates the class immediately and writes a site-wide cookie that lasts one year; this is a browser preference separate from the signed session.

The root layout also loads Inter for body text and Plus Jakarta Sans for display text, and sets link preview metadata. The [manifest](../src/app/manifest.ts) declares the app icons and theme colors.

Rigour is a single-workspace internal CRM. Slack, Linear, and GitHub are link-outs rather than synced integrations. Integration connections and context chunks are backend groundwork, not features exposed in the workspace. There is no customer portal or user-facing AI feature.
