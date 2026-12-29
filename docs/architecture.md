# Architecture

Next.js serves the workspace, sign-in pages, and APIs. A separate worker runs background jobs from a PostgreSQL queue. The browser doesn't connect to PostgreSQL directly.

## Request flow

```mermaid
flowchart LR
    Browser["Browser: workspace UI and command palette"]
    subgraph Next["Next.js App Router"]
        Pages["Protected workspace pages"]
        Access["Signup, login, and auth routes"]
        Api["Protected record and search APIs"]
        Export["Status export server action"]
        Session["Session verification and user lookup"]
        Queries["Record stores and read models"]
        Ready["GET /api/ready — Node.js route"]
        Db["Drizzle ORM and separate pg pools"]
        subgraph Context["Integration ingestion and context retrieval"]
            Connections["Integration store"]
            Tokens["Token encryption"]
            Search["Hybrid context search"]
        end
    end
    Postgres[("PostgreSQL 16 + pgvector")]
    Browser --> Access
    Browser --> Pages
    Browser -->|"Search, create, update, delete"| Api
    Browser -->|"Export Status"| Export
    Browser -->|"Direct readiness probe"| Ready
    Api --> Search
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
    Ready -->|"Runtime pool"| Db
    Db -->|"Workspace transactions and system queries"| Postgres
```

The [workspace layout](../src/app/%28app%29/layout.tsx) uses the session cookie to look up a server-backed session and its workspace membership. Requests without a valid session redirect to `/login`. The [auth handlers](../src/lib/auth-handlers.ts) expose signup, login, logout, session lookup, email verification, and password reset. Self-hosted signup creates the first usable user only; demo users are excluded from that check. Hosted signup creates a workspace for the new owner and requires email verification before password sign-in.

| Workspace route                     | Responsibility                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                 | The [Command Center](../src/lib/command-center.ts) reads open follow-ups, unresolved blockers, quiet accounts with active use cases, and go-live targets for use cases in Scoping, Validation, or Building. `?scope=mine` filters by FDE ownership. Completing a follow-up or resolving a blocker updates the underlying record via its API. |
| `/accounts`, `/accounts/[id]`       | Search and filter accounts, manage details and contacts, and view related use cases. Account detail has Overview, Asks, Activity, Deployments, and Context tabs.                                                                                                                                                                             |
| `/use-cases`, `/use-cases/[id]`     | Browse the stage board or list, create a use case, and manage its details. Use Case detail has Overview, Asks, and Activity tabs; its asks and activities are scoped to that use case.                                                                                                                                                       |
| `/deployments`, `/deployments/[id]` | Filter and manage per-account infrastructure, networking, connectors and private links, and see which use cases run there.                                                                                                                                                                                                                   |
| `/feedback`                         | [Product Feedback](../src/lib/feedback.ts) filters Product Feedback asks on active accounts and generates a Markdown digest. It does not read directly from an issue tracker.                                                                                                                                                                |
| `/integrations`                     | Connect Slack, Linear, Google Calendar, and GitHub; sync the calendar and context index; configure AI and MCP.                                                                                                                                                                                                                               |
| `/briefs`                           | Open a pre-call brief from Upcoming Calls or send it to your Slack DM.                                                                                                                                                                                                                                                                       |
| `/patterns`                         | Group similar Product Feedback and Blocker asks across active accounts.                                                                                                                                                                                                                                                                      |
| `/closeouts`, `/closeouts/new`      | Draft a closeout from an existing transcript and review drafts from the web or Rigour Live before writing to the CRM.                                                                                                                                                                                                                        |
| `/settings/team`, `/settings/audit` | View membership and manage invitations, roles, and approved-summary indexing; admins can view recent audit events.                                                                                                                                                                                                                           |

The [workspace sidebar](../src/components/workspace-sidebar.tsx) hosts the [command palette](../src/components/command-palette/command-palette.tsx), navigation, and account menu. Select **Search** or press Cmd+K / Ctrl+K to open the palette; results link to accounts, use cases, deployments, contacts, and asks. Quick-add actions use the same record APIs as the detail views.

Accounts, Use Cases, and Product Feedback share a [filter toolbar](../src/components/filter-toolbar.tsx). It stores search and filter selections in the URL query string and shows removable chips for active selections.

### Record and search APIs

These [route handlers](../src/app/api/) check the session independently of the workspace layout. Server-rendered pages query the stores directly rather than making requests to their own APIs.

| Path                                                                 | Methods            |
| -------------------------------------------------------------------- | ------------------ |
| `/api/accounts`, `/api/use-cases`, `/api/deployments`                | GET, POST          |
| `/api/accounts/[id]`, `/api/use-cases/[id]`, `/api/deployments/[id]` | GET, PATCH, DELETE |
| `/api/accounts/[id]/contacts`                                        | GET, POST          |
| `/api/accounts/[id]/contacts/[contactId]`                            | PATCH, DELETE      |
| `/api/asks`, `/api/activities`                                       | GET, POST          |
| `/api/asks/[id]`, `/api/activities/[id]`                             | PATCH, DELETE      |
| `/api/search?q=...`                                                  | GET                |

Account DELETE archives rather than deleting the row. Activity entries can link to a use case and an ask, and only Follow-up entries can have a due date or be marked complete.

### Markdown exports

**Export Status** on an account or use case overview calls the authenticated [status export server action](../src/lib/status-export-action.ts), not a public export API. It reads the selected record, scoped asks, open follow-ups, and the five most recent activity entries. The account report also includes its use cases. Both status reports and the feedback digest can be previewed, copied, or downloaded as `.md` in the browser.

### Health and readiness checks

The production Compose healthcheck calls [`GET /api/health`](../src/app/api/health/route.ts) to check web process liveness without contacting PostgreSQL. [`GET /api/ready`](../src/app/api/ready/route.ts) runs every check on the runtime connection. See [liveness and readiness probes](self-hosting.md#liveness-and-readiness-probes) for the response contract.

## Roles & Permissions

Roles belong to a user's membership in a workspace. Higher roles inherit lower-role permissions.

| Minimum role | API permissions                                                                                                                                                                                                                                                       | Workspace UI                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `viewer`     | Read CRM records (accounts, deployments, use cases, contacts, asks, and activities), search, view briefs and patterns, look up active calls and live context, and read the team roster. AI answers, agent Q&A, and live queries are read-only even when sent as POST. | Browse records and team members, search, and ask questions; no CRM editing controls or pending invites. |
| `member`     | Create, update, and delete CRM records; submit closeouts and approve or dismiss items; find patterns; sync or clear calendar events; manage account context sources and run indexing.                                                                                 | Use CRM editing tools, including quick-add, and run calendar sync and context indexing.                 |
| `admin`      | Manage AI settings, MCP tokens, integration connections and Slack channels, approved-summary indexing, pending team invites, and members who aren't owners. View workspace audit events.                                                                              | Configure connections, AI, and MCP, manage the team, and view Audit.                                    |
| `owner`      | Invite, assign, change, or remove owners as well as exercising all lower-role permissions. The workspace must keep at least one owner.                                                                                                                                | Manage owner roles in Team settings.                                                                    |

[`requireWorkspaceRole(request, minRole)`](../src/lib/rbac.ts) verifies the session cookie and compares the current workspace membership role with the minimum. It returns `401` for an invalid or missing session and `403` for insufficient permission. Server-rendered UI uses the same role hierarchy to show controls; hiding a control does not replace authorization in its handler. Public auth and invitation endpoints, signed webhooks, and token-authenticated MCP use their own access checks.

Admins and owners can send seven-day, single-use invitations from **Settings → Team**. The server stores only the invitation token hash. [`EntitlementsProvider.checkSeatLimit()`](../src/lib/extensions/registry.ts) runs when issuing an invitation and again before accepting it if acceptance would add a member. Removing a member revokes their sessions for that workspace.

Password reset links are single-use and expire after one hour. Completing a reset invalidates the user's other reset links, revokes all of their active sessions across workspaces, and clears the current browser's session cookie.

Google Sign-In ([`google-oidc.ts`](../src/lib/google-oidc.ts)) is an authorization-code flow with PKCE, state, and nonce through `/api/auth/google/start` and `/api/auth/google/callback`. `user_identities` maps a Google subject to a user; the first sign-in links by email only when Google is authoritative for the address. It uses its own OAuth client, separate from Google Calendar access. See [Google Sign-In](self-hosting.md#google-sign-in).

## Data model

Accounts are the customer organizations. Use Cases are implementation projects, contacts are customer stakeholders, asks track work or feedback, and activities capture events and follow-ups. Users own accounts and use cases and author activities. [`src/db/schema.ts`](../src/db/schema.ts) is the source of truth; the diagram uses SQL names and shows keys and selected domain fields.

```mermaid
erDiagram
    workspaces ||..o{ workspace_members : has
    users ||..o{ workspace_members : joins
    workspaces ||..o{ sessions : scopes
    users ||..o{ sessions : signs_in
    workspaces ||..o{ accounts : scopes
    workspaces ||..o{ integration_connections : scopes
    users ||..o{ accounts : owns
    users ||..o{ use_cases : owns
    users ||..o{ activities : authors
    users ||..o{ user_identities : "signs in with"
    accounts ||..o{ use_cases : has
    accounts ||..o{ deployments : has
    deployments |o..o{ use_cases : hosts
    accounts ||..o{ contacts : has
    accounts ||..o{ asks : has
    accounts ||..o{ activities : has
    use_cases |o..o{ asks : groups
    use_cases |o..o{ activities : groups
    asks |o..o{ activities : has
    accounts ||..o{ context_chunks : has
    use_cases |o..o{ context_chunks : groups
    integration_connections |o..o{ context_chunks : supplies
    integration_connections ||..o{ slack_channels : has
    accounts ||..o{ slack_channels : receives
    integration_connections ||..o{ slack_captures : records
    asks |o..o| slack_captures : "captured as"
    activities |o..o| slack_captures : "captured as"

    workspaces {
        uuid id PK
        text slug UK
        boolean index_approved_closeouts
    }
    workspace_members {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        workspace_role role
    }
    sessions {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
    }
    users {
        uuid id PK
        text email UK
        text name
    }
    user_identities {
        uuid id PK
        uuid user_id FK
        text provider
        text provider_subject
    }
    accounts {
        uuid id PK
        uuid workspace_id FK
        text name
        text domain UK "nullable"
        text industry "nullable"
        account_tier tier
        account_health health
        uuid fde_owner_id FK
        timestamptz last_activity_at "nullable"
        timestamptz archived_at "nullable"
    }
    use_cases {
        uuid deployment_id FK "nullable"
        uuid id PK
        uuid account_id FK
        uuid fde_owner_id FK
        text title
        use_case_stage stage
        date target_go_live_date "nullable"
    }

    deployments {
        uuid id PK
        uuid account_id FK
        text name
        deployment_type deployment_type
        cloud_provider cloud_provider
        deployment_environment environment
        deployment_status status
        jsonb connectors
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
        uuid use_case_id FK "nullable"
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
        uuid use_case_id FK "nullable"
        uuid ask_id FK "nullable"
        uuid author_id FK
        activity_kind kind
        timestamptz occurred_at
        timestamptz due_at "nullable"
        timestamptz completed_at "nullable"
    }
    integration_connections {
        uuid id PK
        uuid workspace_id FK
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
        uuid use_case_id FK "nullable"
        uuid connection_id FK "nullable"
        text source
        text source_id
        text source_url "nullable"
        integer chunk_index
        text content
        vector embedding "1536 dimensions, nullable"
        tsvector search_vector "generated English full-text vector"
    }
```

The diagram shows selected relationships; see the [Drizzle schema](../src/db/schema.ts) for all tables. Users are global. Each membership assigns one role: owner, admin, member, or viewer. Tenant records, including API tokens, carry a required `workspace_id`. Composite foreign keys on `(workspace_id, parent_id)` prevent cross-workspace links. Separately, [migration 0016](../drizzle/0016_rls_policies.sql) enables and forces row-level security on tenant data tables. [`withWorkspaceDb()`](../src/db/workspaces.ts) sets the non-bypass `rigour_app` role and `app.workspace_id` locally for each transaction, so workspace filters also apply at the database boundary. The separate system pool handles operations such as workspace discovery and webhook routing; see [database roles](self-hosting.md#database-roles-and-workspace-mode).

Required account links use `ON DELETE CASCADE`: deleting an account deletes its use cases, deployments, contacts, asks, activities, context chunks, Slack channel mappings, synced calendar events, context sources, and call closeouts (which in turn delete their draft items). Deleting a deployment unlinks its use cases, deleting a use case clears its optional links in asks, activities, calendar events, and context chunks, and deleting an ask clears `activities.ask_id`. Deleting an integration connection clears `context_chunks.connection_id` and removes calendar events tied to that connection. These unlinks leave `workspace_id` intact. The required owner and author links to users use `NO ACTION`.

Archiving an account sets `accounts.archived_at` and excludes it and its related records from workspace views without triggering a cascade. The account domain is optional and unique within a workspace when set. Webhook delivery keys and call closeout keys are workspace-scoped. Calendar event IDs are unique per workspace and connection; legacy calendar events have no connection and remain unique within the workspace. Each workspace has at most one AI settings row. The external integration key `(provider, external_account_id)` remains globally unique; Google Calendar includes the workspace ID in its external identifier, so the same calendar can be connected separately to multiple workspaces. Logging activity advances the account's `last_activity_at` when the new entry is more recent.

Moving a use case to another account reassigns its linked asks, activities, and context chunks to the destination account in the same transaction. Records linked only to the original account stay there. The use case drops its previous deployment link unless it explicitly selects a deployment in the new account.

| PostgreSQL enum         | Values                                                        |
| ----------------------- | ------------------------------------------------------------- |
| `account_tier`          | Enterprise, Mid-Market, Startup                               |
| `account_health`        | Green, Yellow, Red                                            |
| `use_case_stage`        | Scoping, Validation, Building, Live, Handover, Paused         |
| `contact_persona`       | Champion, Technical Lead, Exec Sponsor, Operator              |
| `ask_kind`              | Delivery Task, Blocker, Product Feedback, Integration Promise |
| `ask_waiting_on`        | FDE, Customer, Core Product                                   |
| `ask_status`            | Open, In Progress, Blocked, Done, Won't Do                    |
| `ask_priority`          | P0, P1, P2                                                    |
| `activity_kind`         | Call, Slack Decision, Milestone, Note, Follow-up              |
| `integration_auth_type` | oauth, api_token                                              |

## Integration context

An `integration_connections` row is workspace-wide, not tied to a CRM account, and unique by `(provider, external_account_id)`. [`integration-store.ts`](../src/lib/integration-store.ts) stores OAuth and API access tokens and optional refresh tokens encrypted with AES-256-GCM ([`token-encryption.ts`](../src/lib/token-encryption.ts)) and records named sync cursors per connection.

Each `context_chunks` row holds source metadata, text, and an optional embedding (up to 1536 dimensions, zero-padded) with the model that made it. [`context-search.ts`](../src/lib/context-search.ts) takes query text, an optional embedding, and its model. It searches one non-archived account, or all of them, optionally narrowed to one use case. It ranks up to 50 candidates each by pgvector cosine distance and PostgreSQL English full-text relevance, then combines the rankings with reciprocal rank fusion (10 results by default). The generated `search_vector` column has a GIN index, and `embedding` an HNSW index, so semantic ranking can be approximate. Both rankings are filtered by workspace; with pgvector's iterative scan, rows outside the filter don't use up the candidate limit (up to pgvector's `hnsw.max_scan_tuples`, 20,000 by default). Before pgvector 0.8, which has no iterative scan, semantic ranking bypasses the index and is exact.

Chunks without an embedding are found by keyword only. The account **Context** tab uses `GET /api/accounts/[id]/context` to search indexed context; `POST` and `DELETE` on the same route manage sources. The workspace command palette uses separate CRM record search.

## Slack

A Slack workspace is connected with OAuth or a pasted bot token, and each channel is mapped to one account on the Integrations page (`slack_channels`). The [event handler](../src/lib/slack-handlers.ts) verifies Slack's signature, routes the event to the connected Rigour workspace, and deduplicates and enqueues it before acknowledging delivery.

- **Ingestion** ([`slack-ingest.ts`](../src/lib/slack-ingest.ts)) stores one thread per `source_id` (`channel:thread_ts`), split into chunks. A new, edited, or deleted message refetches and replaces the thread. The account's `last_activity_at` advances to the newest message.
- **Tokens** ([`token-refresh.ts`](../src/lib/token-refresh.ts)): `getValidAccessToken()` refreshes an expiring rotating token under a Postgres advisory lock and commits it apart from the caller's transaction. See [token rotation](integrations.md#token-rotation).
- **Sync** runs when a channel is mapped and on demand. It reads the last 30 days of history (longer if the last sync is older) and ingests threads active since the channel's cursor. Missed edits and deletions, and missed replies to threads started before that window, are not recovered.
- **Capture** ([`slack-capture.ts`](../src/lib/slack-capture.ts)): the Ask emoji creates an open P2 Delivery Task waiting on the FDE; the Follow-up emoji creates a Follow-up authored by the Rigour user with the reactor's email, or the account's FDE owner. Only members of the connected workspace can capture, not Slack Connect guests. `slack_captures` prevents duplicates.
- **Embeddings** come from the configured [AI provider](self-hosting.md#ai-providers).
- Removing a channel mapping deletes its chunks. Disconnecting a workspace keeps them. Asks and follow-ups are kept in both cases. Archived accounts receive nothing.

The [worker](../src/lib/job-worker.ts) processes queued events and channel syncs. Jobs use leases and are retried with backoff; see [worker operations](self-hosting.md#background-worker).

## Tracker status sync

Linear and GitHub implement [`TrackerAdapter`](../src/lib/trackers/adapter.ts), an [`IntegrationAdapter`](../src/lib/integration-adapter.ts). An ask links to a tracker item by its `external_url`; the link itself does not need a connection. [Linear OAuth](integrations.md#linear) stores a workspace connection for organization-scoped webhook routing and outbound updates. With a [GitHub App](integrations.md#github), an `integration_connections` row (`provider = 'github'`) records each installation ID: writes and repository indexing are limited to its repositories with tokens minted on demand, webhooks are routed to its workspace, and indexed chunks carry its `connection_id`.

- **Inbound:** `/api/linear/webhook` and `/api/github/webhook` have no session. They verify the provider's HMAC signature (and Linear's one-minute timestamp window), then [`tracker-store.ts`](../src/lib/tracker-store.ts) marks linked asks Done and logs Milestones in one transaction. Only asks that were not already Done change, so redeliveries do nothing.
- **Outbound:** after `PATCH /api/asks/[id]` changes a status, the adapter pushes it after the response. `TRACKER_SYNC_MODE` selects only the transport: an in-process mock (default) or the real API.

## Calendar sync

[`GoogleCalendarAdapter`](../src/lib/calendar/index.ts) returns Calendar API v3 events from an in-process mock feed (default) or from a workspace's [Google Calendar OAuth connection](integrations.md#google-calendar-oauth). [`calendar/store.ts`](../src/lib/calendar/store.ts) [matches](../src/lib/calendar/match.ts) them and replaces that workspace and connection's rows in `calendar_events`, a cache that the Command Center reads. Contact names are joined at read time. `POST /api/calendar/sync` refreshes the cache; `DELETE` clears it. The optional [brief schedule](self-hosting.md#rigour-bot-and-briefs) can also refresh a live calendar.

## Docs and repo indexing

[`context-index`](../src/lib/context-index/store.ts) loads GitHub and Markdown documents through [adapters](../src/lib/context-index/adapters.ts) (mock fixtures by default), renders deployment records as text, and writes them to `context_chunks` with `source`, `source_id`, and `source_url`. Unchanged documents are not rewritten; their chunks are re-embedded if embeddings are missing or use a different model. `POST /api/context/index` indexes synchronously. The Integrations page queues **Index all accounts** and **Sync calendar** through `POST /api/settings/sync`. The [worker](../src/lib/job-worker.ts) also enqueues optional context indexing, pattern clustering, calendar refresh, and brief schedules.

## AI providers and cited answers

[`src/lib/ai/`](../src/lib/ai/) holds the chat and embeddings adapters. `ai_settings` stores one RLS-scoped row per workspace with `mode` (`managed`, `byok`, or `ollama`), provider/model overrides, optional self-hosted base URLs (`llm_base_url`, `embeddings_base_url`), and AES-256-GCM API keys bound to the workspace context (`ai:<workspaceId>:<provider>`). [`config.ts`](../src/lib/ai/config.ts) merges the active workspace's `ai_settings` row over the environment in `self_hosted` mode; in `hosted` mode, server environment keys are not exposed as BYOK defaults, `ollama` is disabled, and [`http.ts`](../src/lib/ai/http.ts) enforces an SSRF guard that restricts requests to official Anthropic and OpenAI HTTPS endpoints with redirects disabled.

Before dispatching any chat or embedding request, [`llm.ts`](../src/lib/ai/llm.ts) and [`embeddings.ts`](../src/lib/ai/embeddings.ts) invoke the active [`AiProviderExtension`](../src/lib/extensions/types.ts) hooks (`resolveConfig`, `authorize`, and `recordUsage`), allowing a hosted overlay to inject managed credentials, enforce workspace quotas, and meter token usage. When an admin saves a new embedding model via `PUT /api/settings/ai`, [`reembed.ts`](../src/lib/ai/reembed.ts) schedules an asynchronous workspace re-embed job (`after()`) that updates stale `context_chunks` in batches without blocking the response.

`POST /api/ai/answer` takes `question` and optional `accountId` and `useCaseId`, retrieves up to 8 chunks by hybrid search (keywords match any word; semantic matches below a per-provider similarity floor are dropped), and returns `answer` plus `citations` of `source_type`, `url`, and `excerpt`. Citation `[n]` in the answer refers to `citations[n - 1]`. All retrieved chunks are listed, and a small model may omit the inline numbers. Retrieval covers `context_chunks` only, not asks or other CRM records. `GET` and `PUT /api/settings/ai` manage each workspace's AI settings.

## Context agent

The **Ask agent** button at the top right of the app header or `Cmd+J` / `Ctrl+J` opens a chat panel scoped to the account, use case, or deployment page you are on, otherwise the whole workspace. [`src/lib/agent/`](../src/lib/agent/) builds numbered sources from current CRM records (accounts, use cases, deployments, open asks, recent activities), ranked by word overlap with the question, plus indexed context retrieved as for cited answers. `POST /api/agent` takes `messages` and an optional `scope`, and returns `answer`, `citations`, and `drafts`. The conversation lives only in the browser.

The model has three tools: `propose_ask`, `propose_follow_up`, and `propose_activity`. They are offered only when the message asks for a record (for example "Create an ask…", "Log…", or "Remind me…"), because small local models otherwise call them to answer questions. A tool call only produces a draft. **Approve** sends it to the ordinary `POST /api/asks` or `POST /api/activities`; nothing is written before that. Indexed text can try to steer the model, so read a draft before approving it. The agent does not edit existing records.

## Rigour Live

[`apps/desktop`](../apps/desktop/) is a Tauri app: a React window over Rust commands. [`auth.rs`](../apps/desktop/src-tauri/src/auth.rs) signs in to the web API and keeps the session cookie in memory. [`audio.rs`](../apps/desktop/src-tauri/src/audio.rs) captures the microphone and system audio as 16 kHz mono. [`stt.rs`](../apps/desktop/src-tauri/src/stt.rs) streams it to local Whisper, Deepgram or a test double, and [`transcript.rs`](../apps/desktop/src-tauri/src/transcript.rs) keeps a rolling in-memory transcript. [`calls.rs`](../apps/desktop/src-tauri/src/calls.rs) binds it to the current call from `GET /api/calendar/active` ([`active.ts`](../src/lib/calendar/active.ts)). `POST /api/live/context` ([`src/lib/live/`](../src/lib/live/)) matches recent lines against the account's records, by rules and optionally through the model. `POST /api/live/query` is a two-line form of the Context Agent. When a call ends, `POST /api/live/closeouts` ([`src/lib/closeouts/`](../src/lib/closeouts/)) stores drafts in `call_closeouts` and `closeout_items` ([`0012_call_closeouts.sql`](../drizzle/0012_call_closeouts.sql)); approving an item on `/closeouts` writes the record through the same stores as the web forms. See [Rigour Live](desktop.md).

### Web call closeouts

The [web closeout form](web-call-closeouts.md) parses pasted or uploaded transcripts in the browser and submits them to the same `POST /api/live/closeouts` endpoint as the desktop app. Neither path stores the raw transcript. On approval, a call summary becomes a timeline activity; if the workspace opts in, it also becomes an indexed `meeting` chunk.

## MCP and patterns

The [MCP server](mcp.md) exposes five tools through `POST /api/mcp`. It authenticates with a bearer token, not a browser session. Admins and owners issue and revoke tokens from Integrations via `POST /api/settings/tokens` and `DELETE /api/settings/tokens/[id]`; `api_tokens` stores each token's hash, owner, workspace, scopes (`read`, `write`), and optional expiry. Each request checks that the token has not expired and that its owner is still a workspace member; each tool checks its scope.

[`src/lib/patterns/`](../src/lib/patterns/) groups similar asks using embeddings or a keyword fallback. `pattern_runs` records the most recent grouping; the [Patterns page](self-hosting.md#cross-account-patterns) reads current account and ask data when displaying it.

## Schema changes and fixtures

[`drizzle.config.ts`](../drizzle.config.ts) reads `.env` if present, uses `DATABASE_URL` for the connection, and points Drizzle Kit at the TypeScript schema and the [`drizzle/`](../drizzle/) migration directory. `npm run db:migrate` applies checked-in SQL, starting with [`0000_initial.sql`](../drizzle/0000_initial.sql). Migrations are separate from app startup.

[`0001_account_archive.sql`](../drizzle/0001_account_archive.sql) makes account domains optional and adds the archive timestamp. [`0002_account_industry.sql`](../drizzle/0002_account_industry.sql) adds an optional industry.

[`0003_pgvector_context_chunks.sql`](../drizzle/0003_pgvector_context_chunks.sql) enables the `vector` extension and creates the integration connection and context chunk tables.

[`0004_rename_delivery_to_use_cases.sql`](../drizzle/0004_rename_delivery_to_use_cases.sql) renames the original delivery records and their references to use cases. [`0005_infrastructure_deployments.sql`](../drizzle/0005_infrastructure_deployments.sql) creates a separate infrastructure deployment table and adds an optional deployment link to each use case.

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

Vitest covers authentication, record API handlers, health, search helpers, feedback filters and Markdown, status Markdown, schema metadata, token encryption, and seed fixtures without PostgreSQL. The [database suite](../src/db/database.test.ts) exercises migrations, repeatable seeding, and foreign-key deletion behavior. The [integration context suite](../src/db/context.test.ts) covers encrypted credentials, sync cursors, hybrid ranking and scoping, and chunk reassignment when a use case moves. Both suites use disposable PostgreSQL databases with pgvector. See [Local setup](local-setup.md#checks-and-tests) for both test commands.

[Playwright](../playwright.config.ts) runs Chromium workflows against a production Next.js build. Its [test server](../e2e/start-server.ts) migrates and seeds a separate database and drops it at shutdown. The [browser tests](../e2e/) cover first-user signup, linked delivery records, [infrastructure deployments](../e2e/deployments.spec.ts), command palette search and quick-add, [feedback and status exports](../e2e/exports.spec.ts), and responsive layouts. The [triage workflow](../e2e/triage.spec.ts) checks scope switching and tooltips. The [theme workflow](../e2e/theme.spec.ts) checks account details, both theme switches, reload persistence, no horizontal overflow in Night Stone, and the mobile Command Center follow-up dialog.

## Deployment

For [local development](local-setup.md), PostgreSQL runs in Docker Compose and the web app and worker run on the host. The [production Compose stack](../compose.production.yml) runs them all in containers, along with Ollama. The app's port is published only on loopback for a trusted HTTPS reverse proxy, and PostgreSQL has no published host port. Run the one-off `tools` service to apply migrations before starting the app and worker. See [Self-host Rigour](self-hosting.md) for setup and operations.

```mermaid
flowchart LR
    Team["Team browser"] -->|"HTTPS"| Proxy["Trusted reverse proxy"]
    Proxy -->|"Loopback host port"| App
    subgraph Production["Production Docker Compose"]
        App["Next.js app"]
        Worker["Background worker"]
        Ollama["Ollama"]
        Tools["One-off migration service"]
        Data[("PostgreSQL 16 + pgvector")]
        App -->|"Application queries"| Data
        Worker -->|"Jobs and heartbeat"| Data
        App -->|"Local AI"| Ollama
        Worker -->|"Local AI"| Ollama
        Tools -->|"Drizzle migrations enable vector"| Data
    end
```

## Branding and scope

The 01 Loop identity lives in the [shared logo component](../src/components/brand.tsx), [static brand assets](../public/brand/), [global styles](../src/app/globals.css), and [README banners](brand/readme-banners/). Mist Parchment (Light) and Night Stone (Dark) share typography but use separate surface and accent tokens. The logo swaps with the theme.

[`theme.ts`](../src/lib/theme.ts) defines the theme names and the `rigour-theme` cookie. The [root layout](../src/app/layout.tsx) reads the preference on the server and sets the initial `dark` class on `<html>` before hydration; the workspace layout initializes the account menu with the same preference. Switching themes updates the class immediately and writes a site-wide cookie that lasts one year, separate from the sign-in session. Without a valid dark preference, the app is Light.

The root layout also loads Inter for body text and Plus Jakarta Sans for display text, and sets link preview metadata. The [manifest](../src/app/manifest.ts) declares the app icons and theme colors.

Rigour is an internal CRM, not a customer portal. Self-hosted mode serves a single workspace; hosted mode scopes each session and tenant's data to a workspace.

The [extension registry](extensions.md) is the boundary where a hosted or commercial distribution replaces the open-source defaults.
