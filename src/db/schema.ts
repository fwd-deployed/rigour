import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { tokenScopes } from "../lib/mcp/scopes";
import { healthValues, tierValues } from "../lib/accounts";
import {
  cloudProviders,
  deploymentEnvironments,
  deploymentStatuses,
  deploymentTypes,
  type DeploymentConnector,
} from "../lib/deployment-topology";

export const accountTier = pgEnum("account_tier", tierValues);
export const accountHealth = pgEnum("account_health", healthValues);
export const stageOfUseCase = pgEnum("use_case_stage", [
  "Scoping",
  "Validation",
  "Building",
  "Live",
  "Handover",
  "Paused",
]);
export const contactPersona = pgEnum("contact_persona", [
  "Champion",
  "Technical Lead",
  "Exec Sponsor",
  "Operator",
]);
export const askKind = pgEnum("ask_kind", [
  "Delivery Task",
  "Blocker",
  "Product Feedback",
  "Integration Promise",
]);
export const askWaitingOn = pgEnum("ask_waiting_on", [
  "FDE",
  "Customer",
  "Core Product",
]);
export const askStatus = pgEnum("ask_status", [
  "Open",
  "In Progress",
  "Blocked",
  "Done",
  "Won't Do",
]);
export const askPriority = pgEnum("ask_priority", ["P0", "P1", "P2"]);
export const activityKind = pgEnum("activity_kind", [
  "Call",
  "Slack Decision",
  "Milestone",
  "Note",
  "Follow-up",
]);

export const integrationAuthType = pgEnum("integration_auth_type", [
  "oauth",
  "api_token",
]);

export const aiMode = pgEnum("ai_mode", ["managed", "byok", "ollama"]);

export const embeddingDimensions = 1536;

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const users = pgTable("users", {
  id: uuid().defaultRandom().primaryKey(),
  email: text().notNull().unique(),
  name: text().notNull(),
  passwordHash: text("password_hash").notNull(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  ...timestamps(),
});

export const workspaceRole = pgEnum("workspace_role", [
  "owner",
  "admin",
  "member",
  "viewer",
]);

export const workspaces = pgTable("workspaces", {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  indexApprovedCloseouts: boolean("index_approved_closeouts")
    .default(false)
    .notNull(),
  ...timestamps(),
});

const workspaceIdColumn = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text().notNull(),
    target: text(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt.desc(),
    ),
    index("audit_logs_workspace_action_idx").on(
      table.workspaceId,
      table.action,
    ),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    index("sessions_user_idx").on(table.userId),
    index("sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const emailVerificationTokens = pgTable(
  "email_verification_tokens",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [index("email_verification_tokens_user_idx").on(table.userId)],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [index("password_reset_tokens_user_idx").on(table.userId)],
);

export const userIdentities = pgTable(
  "user_identities",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text().notNull(),
    providerSubject: text("provider_subject").notNull(),
    email: text().notNull(),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    unique("user_identities_provider_subject_unique").on(
      table.provider,
      table.providerSubject,
    ),
    unique("user_identities_user_provider_unique").on(
      table.userId,
      table.provider,
    ),
  ],
);

export const desktopAuthCodes = pgTable(
  "desktop_auth_codes",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    index("desktop_auth_codes_user_idx").on(table.userId),
    index("desktop_auth_codes_expiry_idx").on(table.expiresAt),
  ],
);

export const workerHeartbeat = pgTable(
  "worker_heartbeat",
  {
    id: integer().primaryKey(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  },
  (table) => [check("worker_heartbeat_singleton", sql`${table.id} = 1`)],
);

export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    email: text().notNull(),
    role: workspaceRole().notNull().default("member"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    index("workspace_invites_workspace_idx").on(table.workspaceId),
    index("workspace_invites_workspace_email_idx").on(
      table.workspaceId,
      table.email,
    ),
  ],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: workspaceRole().notNull(),
    createdAt: timestamps().createdAt,
  },
  (table) => [unique().on(table.workspaceId, table.userId)],
);

// Long-lived credentials for coding agents. Only the hash is stored.
export const apiTokens = pgTable(
  "api_tokens",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    scopes: text({ enum: tokenScopes })
      .array()
      .notNull()
      .default(sql`'{read}'::text[]`),
    /** Null means the token does not expire. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [
    index("api_tokens_user_idx").on(table.userId),
    check(
      "api_tokens_scopes_check",
      sql`cardinality(${table.scopes}) > 0 AND ${table.scopes} <@ '{read,write}'::text[]`,
    ),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    domain: text(),
    industry: text(),
    tier: accountTier().notNull(),
    arr: integer(),
    health: accountHealth().default("Green").notNull(),
    fdeOwnerId: uuid("fde_owner_id")
      .notNull()
      .references(() => users.id),
    partnerOwner: text("partner_owner"),
    slackChannelUrl: text("slack_channel_url"),
    docsUrl: text("docs_url"),
    environmentNotes: text("environment_notes"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    unique().on(table.workspaceId, table.domain),
    index("accounts_fde_owner_idx").on(table.fdeOwnerId),
  ],
);

export const deploymentType = pgEnum("deployment_type", deploymentTypes);
export const deploymentEnvironment = pgEnum(
  "deployment_environment",
  deploymentEnvironments,
);
export const deploymentStatus = pgEnum("deployment_status", deploymentStatuses);
export const cloudProvider = pgEnum("cloud_provider", cloudProviders);

export const deployments = pgTable(
  "deployments",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    name: text().notNull(),
    deploymentType: deploymentType("deployment_type").notNull(),
    environment: deploymentEnvironment().notNull(),
    status: deploymentStatus().notNull(),
    cloudProvider: cloudProvider("cloud_provider").notNull(),
    region: text(),
    networkingStack: text("networking_stack"),
    connectors: jsonb().$type<DeploymentConnector[]>().notNull().default([]),
    securityAndComplianceNotes: text("security_and_compliance_notes"),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    foreignKey({
      name: "deployments_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    index("deployments_account_idx").on(table.accountId),
  ],
);

// Drizzle cannot express the SET NULL column lists defined in migration 0015.
export const useCases = pgTable(
  "use_cases",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    title: text().notNull(),
    stage: stageOfUseCase().notNull(),
    deploymentId: uuid("deployment_id"),
    targetGoLiveDate: date("target_go_live_date"),
    successCriteria: text("success_criteria"),
    promisedIntegrations: text("promised_integrations"),
    complianceNotes: text("compliance_notes"),
    repoUrl: text("repo_url"),
    trackerUrl: text("tracker_url"),
    fdeOwnerId: uuid("fde_owner_id")
      .notNull()
      .references(() => users.id),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    foreignKey({
      name: "use_cases_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "use_cases_workspace_deployment_id_fk",
      columns: [table.workspaceId, table.deploymentId],
      foreignColumns: [deployments.workspaceId, deployments.id],
    }).onDelete("set null"),

    index("use_cases_account_idx").on(table.accountId),
    index("use_cases_deployment_idx").on(table.deploymentId),
    index("use_cases_fde_owner_idx").on(table.fdeOwnerId),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    name: text().notNull(),
    email: text(),
    roleTitle: text("role_title"),
    persona: contactPersona().notNull(),
    commsChannel: text("comms_channel"),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "contacts_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    index("contacts_account_idx").on(table.accountId),
  ],
);

export const asks = pgTable(
  "asks",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    useCaseId: uuid("use_case_id"),
    title: text().notNull(),
    description: text(),
    kind: askKind().notNull(),
    waitingOn: askWaitingOn("waiting_on").notNull(),
    status: askStatus().notNull(),
    priority: askPriority().notNull(),
    externalUrl: text("external_url"),
    tags: text()
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    foreignKey({
      name: "asks_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "asks_workspace_use_case_id_fk",
      columns: [table.workspaceId, table.useCaseId],
      foreignColumns: [useCases.workspaceId, useCases.id],
    }).onDelete("set null"),

    index("asks_account_idx").on(table.accountId),
    index("asks_use_case_idx").on(table.useCaseId),
  ],
);

// The latest clustering run. Only membership is kept, so that rollups always
// read current asks and ARR.
export const patternRuns = pgTable("pattern_runs", {
  workspaceId: workspaceIdColumn(),
  id: uuid().defaultRandom().primaryKey(),
  method: text().notNull(),
  themes: jsonb().$type<string[][]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const activities = pgTable(
  "activities",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    useCaseId: uuid("use_case_id"),
    askId: uuid("ask_id"),
    kind: activityKind().notNull(),
    summary: text().notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    foreignKey({
      name: "activities_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "activities_workspace_use_case_id_fk",
      columns: [table.workspaceId, table.useCaseId],
      foreignColumns: [useCases.workspaceId, useCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "activities_workspace_ask_id_fk",
      columns: [table.workspaceId, table.askId],
      foreignColumns: [asks.workspaceId, asks.id],
    }).onDelete("set null"),

    index("activities_account_occurred_idx").on(
      table.accountId,
      table.occurredAt,
    ),
    index("activities_use_case_idx").on(table.useCaseId),
    index("activities_ask_idx").on(table.askId),
    index("activities_author_idx").on(table.authorId),
  ],
);

// Slack messages the app has sent, so retries and schedules send them once.
export const slackDeliveries = pgTable(
  "slack_deliveries",
  {
    workspaceId: workspaceIdColumn(),
    key: text().notNull(),
    createdAt: timestamps().createdAt,
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.key] })],
);

export const backgroundJobKind = pgEnum("background_job_kind", [
  "slack_event",
  "slack_sync",
  "calendar_sync",
  "context_index",
  "pattern_clustering",
  "pre_call_briefs",
  "monday_triage",
]);

export const backgroundJobState = pgEnum("background_job_state", [
  "queued",
  "running",
  "succeeded",
  "dead_letter",
]);

export const backgroundJobs = pgTable(
  "background_jobs",
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: workspaceIdColumn(),
    kind: backgroundJobKind().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    state: backgroundJobState().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    availableAt: timestamp("available_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    lastError: text("last_error"),
    activeKey: text("active_key"),
    scheduleKey: text("schedule_key"),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    unique().on(table.workspaceId, table.scheduleKey),
    uniqueIndex("background_jobs_active_key_idx")
      .on(table.workspaceId, table.activeKey)
      .where(sql`${table.state} IN ('queued', 'running')`),
    index("background_jobs_available_idx")
      .on(table.workspaceId, table.availableAt, table.id)
      .where(sql`${table.state} = 'queued'`),
    index("background_jobs_lease_idx")
      .on(table.workspaceId, table.lockedUntil)
      .where(sql`${table.state} = 'running'`),
    check(
      "background_jobs_attempts_check",
      sql`${table.attempts} BETWEEN 0 AND ${table.maxAttempts} AND ${table.maxAttempts} > 0`,
    ),
  ],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    workspaceId: workspaceIdColumn(),
    provider: text().notNull(),
    deliveryId: text("delivery_id").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.provider, table.deliveryId],
    }),
  ],
);

export const syncRuns = pgTable(
  "sync_runs",
  {
    workspaceId: workspaceIdColumn(),
    jobId: uuid("job_id").primaryKey(),
    integrationKey: text("integration_key").notNull(),
    summary: text(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "sync_runs_workspace_job_id_fk",
      columns: [table.workspaceId, table.jobId],
      foreignColumns: [backgroundJobs.workspaceId, backgroundJobs.id],
    }).onDelete("cascade"),
    index("sync_runs_integration_idx").on(
      table.workspaceId,
      table.integrationKey,
      table.createdAt.desc(),
      table.jobId,
    ),
  ],
);

// A cache of upcoming events that matched an account; each sync replaces it.
export const calendarEvents = pgTable(
  "calendar_events",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    externalId: text("external_id").notNull(),
    connectionId: uuid("connection_id"),
    title: text().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    url: text(),
    meetingUrl: text("meeting_url"),
    attendeeEmails: text("attendee_emails").array().notNull(),
    accountId: uuid("account_id").notNull(),
    useCaseId: uuid("use_case_id"),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    unique()
      .on(table.workspaceId, table.connectionId, table.externalId)
      .nullsNotDistinct(),
    foreignKey({
      name: "calendar_events_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "calendar_events_workspace_use_case_id_fk",
      columns: [table.workspaceId, table.useCaseId],
      foreignColumns: [useCases.workspaceId, useCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "calendar_events_workspace_connection_id_fk",
      columns: [table.workspaceId, table.connectionId],
      foreignColumns: [
        integrationConnections.workspaceId,
        integrationConnections.id,
      ],
    }).onDelete("cascade"),

    index("calendar_events_account_idx").on(table.accountId),
    index("calendar_events_starts_idx").on(table.startsAt),
  ],
);

// URLs added for indexing, besides use case repositories and deployments.
export const contextSources = pgTable(
  "context_sources",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    url: text().notNull(),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    foreignKey({
      name: "context_sources_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    unique().on(table.accountId, table.url),
  ],
);

export const integrationConnections = pgTable(
  "integration_connections",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    provider: text().notNull(),
    externalAccountId: text("external_account_id").notNull(),
    authType: integrationAuthType("auth_type").notNull(),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: text()
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    syncCursors: jsonb("sync_cursors")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique().on(table.workspaceId, table.id),

    unique("integration_connections_provider_external_unique").on(
      table.provider,
      table.externalAccountId,
    ),
  ],
);

export const contextChunks = pgTable(
  "context_chunks",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id").notNull(),
    useCaseId: uuid("use_case_id"),
    connectionId: uuid("connection_id"),
    source: text().notNull(),
    sourceId: text("source_id").notNull(),
    sourceUrl: text("source_url"),
    chunkIndex: integer("chunk_index").default(0).notNull(),
    content: text().notNull(),
    embedding: vector({ dimensions: embeddingDimensions }),
    embeddingModel: text("embedding_model"),
    searchVector: tsvector("search_vector")
      .notNull()
      .generatedAlwaysAs(sql`to_tsvector('english', "content")`),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "context_chunks_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "context_chunks_workspace_use_case_id_fk",
      columns: [table.workspaceId, table.useCaseId],
      foreignColumns: [useCases.workspaceId, useCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "context_chunks_workspace_connection_id_fk",
      columns: [table.workspaceId, table.connectionId],
      foreignColumns: [
        integrationConnections.workspaceId,
        integrationConnections.id,
      ],
    }).onDelete("set null"),

    index("context_chunks_account_idx").on(table.accountId),
    index("context_chunks_use_case_idx").on(table.useCaseId),
    index("context_chunks_connection_idx").on(table.connectionId),
    index("context_chunks_search_idx").using("gin", table.searchVector),
    index("context_chunks_embedding_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
  ],
);

// What a finished call proposes. Nothing reaches the CRM until approved.
export const callCloseouts = pgTable(
  "call_closeouts",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    /** Sent by the caller, so that a retry doesn't draft the call twice. */
    key: uuid().notNull(),
    accountId: uuid("account_id").notNull(),
    title: text().notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    unique().on(table.workspaceId, table.id),
    unique().on(table.workspaceId, table.key),
    foreignKey({
      name: "call_closeouts_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),
  ],
);

export const closeoutItems = pgTable(
  "closeout_items",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    closeoutId: uuid("closeout_id").notNull(),
    position: integer().notNull(),
    type: text({ enum: ["call", "ask", "follow_up", "feedback"] }).notNull(),
    /** The body the record's own API accepts. */
    body: jsonb().$type<Record<string, string | null>>().notNull(),
    status: text({ enum: ["pending", "approved", "dismissed"] })
      .default("pending")
      .notNull(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "closeout_items_workspace_closeout_id_fk",
      columns: [table.workspaceId, table.closeoutId],
      foreignColumns: [callCloseouts.workspaceId, callCloseouts.id],
    }).onDelete("cascade"),
    index("closeout_items_closeout_idx").on(table.closeoutId),
  ],
);

// One row per workspace; empty fields follow the deployment or environment default.
export const aiSettings = pgTable("ai_settings", {
  workspaceId: workspaceIdColumn().primaryKey(),
  mode: aiMode("mode"),
  llmProvider: text("llm_provider"),
  llmModel: text("llm_model"),
  llmBaseUrl: text("llm_base_url"),
  embeddingsProvider: text("embeddings_provider"),
  embeddingsModel: text("embeddings_model"),
  embeddingsBaseUrl: text("embeddings_base_url"),
  anthropicKey: text("anthropic_key"),
  openaiKey: text("openai_key"),
  ...timestamps(),
});

export const slackChannels = pgTable(
  "slack_channels",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    connectionId: uuid("connection_id").notNull(),
    accountId: uuid("account_id").notNull(),
    channelId: text("channel_id").notNull(),
    name: text().notNull(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "slack_channels_workspace_connection_id_fk",
      columns: [table.workspaceId, table.connectionId],
      foreignColumns: [
        integrationConnections.workspaceId,
        integrationConnections.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "slack_channels_workspace_account_id_fk",
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [accounts.workspaceId, accounts.id],
    }).onDelete("cascade"),

    unique("slack_channels_connection_channel_unique").on(
      table.connectionId,
      table.channelId,
    ),
    index("slack_channels_account_idx").on(table.accountId),
  ],
);

// One row per captured reaction target, so Slack retries and repeat reactions
// create nothing new. Deleting the Ask or Follow-up allows capturing it again.
export const slackCaptures = pgTable(
  "slack_captures",
  {
    workspaceId: workspaceIdColumn(),
    id: uuid().defaultRandom().primaryKey(),
    connectionId: uuid("connection_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageTs: text("message_ts").notNull(),
    kind: text({ enum: ["ask", "followup"] }).notNull(),
    askId: uuid("ask_id"),
    activityId: uuid("activity_id"),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    foreignKey({
      name: "slack_captures_workspace_connection_id_fk",
      columns: [table.workspaceId, table.connectionId],
      foreignColumns: [
        integrationConnections.workspaceId,
        integrationConnections.id,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "slack_captures_workspace_ask_id_fk",
      columns: [table.workspaceId, table.askId],
      foreignColumns: [asks.workspaceId, asks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "slack_captures_workspace_activity_id_fk",
      columns: [table.workspaceId, table.activityId],
      foreignColumns: [activities.workspaceId, activities.id],
    }).onDelete("cascade"),

    unique("slack_captures_message_kind_unique").on(
      table.connectionId,
      table.channelId,
      table.messageTs,
      table.kind,
    ),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
  useCases: many(useCases),
  activities: many(activities),
}));

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  fdeOwner: one(users, {
    fields: [accounts.fdeOwnerId],
    references: [users.id],
  }),
  useCases: many(useCases),
  deployments: many(deployments),
  contacts: many(contacts),
  asks: many(asks),
  activities: many(activities),
  contextChunks: many(contextChunks),
}));

export const useCasesRelations = relations(useCases, ({ one, many }) => ({
  account: one(accounts, {
    fields: [useCases.accountId],
    references: [accounts.id],
  }),
  fdeOwner: one(users, {
    fields: [useCases.fdeOwnerId],
    references: [users.id],
  }),
  deployment: one(deployments, {
    fields: [useCases.deploymentId],
    references: [deployments.id],
  }),
  asks: many(asks),
  activities: many(activities),
  contextChunks: many(contextChunks),
}));

export const deploymentsRelations = relations(deployments, ({ one, many }) => ({
  account: one(accounts, {
    fields: [deployments.accountId],
    references: [accounts.id],
  }),
  useCases: many(useCases),
}));

export const contactsRelations = relations(contacts, ({ one }) => ({
  account: one(accounts, {
    fields: [contacts.accountId],
    references: [accounts.id],
  }),
}));

export const asksRelations = relations(asks, ({ one, many }) => ({
  account: one(accounts, {
    fields: [asks.accountId],
    references: [accounts.id],
  }),
  useCase: one(useCases, {
    fields: [asks.useCaseId],
    references: [useCases.id],
  }),
  activities: many(activities),
}));

export const activitiesRelations = relations(activities, ({ one }) => ({
  account: one(accounts, {
    fields: [activities.accountId],
    references: [accounts.id],
  }),
  useCase: one(useCases, {
    fields: [activities.useCaseId],
    references: [useCases.id],
  }),
  ask: one(asks, {
    fields: [activities.askId],
    references: [asks.id],
  }),
  author: one(users, {
    fields: [activities.authorId],
    references: [users.id],
  }),
}));

export const integrationConnectionsRelations = relations(
  integrationConnections,
  ({ many }) => ({ contextChunks: many(contextChunks) }),
);

export const contextChunksRelations = relations(contextChunks, ({ one }) => ({
  account: one(accounts, {
    fields: [contextChunks.accountId],
    references: [accounts.id],
  }),
  useCase: one(useCases, {
    fields: [contextChunks.useCaseId],
    references: [useCases.id],
  }),
  connection: one(integrationConnections, {
    fields: [contextChunks.connectionId],
    references: [integrationConnections.id],
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type UseCase = typeof useCases.$inferSelect;
export type NewUseCase = typeof useCases.$inferInsert;
export type Deployment = typeof deployments.$inferSelect;
export type NewDeployment = typeof deployments.$inferInsert;
export type Contact = typeof contacts.$inferSelect;
export type NewContact = typeof contacts.$inferInsert;
export type Ask = typeof asks.$inferSelect;
export type NewAsk = typeof asks.$inferInsert;
export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
export type IntegrationConnection = typeof integrationConnections.$inferSelect;
export type NewIntegrationConnection =
  typeof integrationConnections.$inferInsert;
export type ContextChunk = typeof contextChunks.$inferSelect;
export type NewContextChunk = typeof contextChunks.$inferInsert;
