import { relations, sql } from "drizzle-orm";
import {
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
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
  ...timestamps(),
});

// Long-lived credentials for coding agents. Only the hash is stored.
export const apiTokens = pgTable(
  "api_tokens",
  {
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
  },
  (table) => [index("api_tokens_user_idx").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    domain: text().unique(),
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
  (table) => [index("accounts_fde_owner_idx").on(table.fdeOwnerId)],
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
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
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
  (table) => [index("deployments_account_idx").on(table.accountId)],
);

export const useCases = pgTable(
  "use_cases",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    title: text().notNull(),
    stage: stageOfUseCase().notNull(),
    deploymentId: uuid("deployment_id").references(() => deployments.id, {
      onDelete: "set null",
    }),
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
    index("use_cases_account_idx").on(table.accountId),
    index("use_cases_deployment_idx").on(table.deploymentId),
    index("use_cases_fde_owner_idx").on(table.fdeOwnerId),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    name: text().notNull(),
    email: text(),
    roleTitle: text("role_title"),
    persona: contactPersona().notNull(),
    commsChannel: text("comms_channel"),
    ...timestamps(),
  },
  (table) => [index("contacts_account_idx").on(table.accountId)],
);

export const asks = pgTable(
  "asks",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    useCaseId: uuid("use_case_id").references(() => useCases.id, {
      onDelete: "set null",
    }),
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
    index("asks_account_idx").on(table.accountId),
    index("asks_use_case_idx").on(table.useCaseId),
  ],
);

// The latest clustering run. Only membership is kept, so that rollups always
// read current asks and ARR.
export const patternRuns = pgTable("pattern_runs", {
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
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    useCaseId: uuid("use_case_id").references(() => useCases.id, {
      onDelete: "set null",
    }),
    askId: uuid("ask_id").references(() => asks.id, { onDelete: "set null" }),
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
export const slackDeliveries = pgTable("slack_deliveries", {
  key: text().primaryKey(),
  createdAt: timestamps().createdAt,
});

// A cache of upcoming events that matched an account; each sync replaces it.
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid().defaultRandom().primaryKey(),
    externalId: text("external_id").notNull().unique(),
    title: text().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    url: text(),
    meetingUrl: text("meeting_url"),
    attendeeEmails: text("attendee_emails").array().notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    useCaseId: uuid("use_case_id").references(() => useCases.id, {
      onDelete: "set null",
    }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
    index("calendar_events_account_idx").on(table.accountId),
    index("calendar_events_starts_idx").on(table.startsAt),
  ],
);

// URLs added for indexing, besides use case repositories and deployments.
export const contextSources = pgTable(
  "context_sources",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    url: text().notNull(),
    createdAt: timestamps().createdAt,
  },
  (table) => [unique().on(table.accountId, table.url)],
);

export const integrationConnections = pgTable(
  "integration_connections",
  {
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
    unique("integration_connections_provider_external_unique").on(
      table.provider,
      table.externalAccountId,
    ),
  ],
);

export const contextChunks = pgTable(
  "context_chunks",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    useCaseId: uuid("use_case_id").references(() => useCases.id, {
      onDelete: "set null",
    }),
    connectionId: uuid("connection_id").references(
      () => integrationConnections.id,
      { onDelete: "set null" },
    ),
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
    index("context_chunks_account_idx").on(table.accountId),
    index("context_chunks_use_case_idx").on(table.useCaseId),
    index("context_chunks_connection_idx").on(table.connectionId),
    index("context_chunks_search_idx").using("gin", table.searchVector),
  ],
);

// What a finished call proposes. Nothing reaches the CRM until approved.
export const callCloseouts = pgTable("call_closeouts", {
  id: uuid().defaultRandom().primaryKey(),
  /** Sent by the caller, so that a retry doesn't draft the call twice. */
  key: uuid().notNull().unique(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  title: text().notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamps().createdAt,
});

export const closeoutItems = pgTable(
  "closeout_items",
  {
    id: uuid().defaultRandom().primaryKey(),
    closeoutId: uuid("closeout_id")
      .notNull()
      .references(() => callCloseouts.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    type: text({ enum: ["call", "ask", "follow_up", "feedback"] }).notNull(),
    /** The body the record's own API accepts. */
    body: jsonb().$type<Record<string, string | null>>().notNull(),
    status: text({ enum: ["pending", "approved", "dismissed"] })
      .default("pending")
      .notNull(),
    ...timestamps(),
  },
  (table) => [index("closeout_items_closeout_idx").on(table.closeoutId)],
);

// A single row of workspace overrides; empty fields follow the environment.
export const aiSettings = pgTable("ai_settings", {
  id: integer().primaryKey(),
  llmProvider: text("llm_provider"),
  llmModel: text("llm_model"),
  embeddingsProvider: text("embeddings_provider"),
  embeddingsModel: text("embeddings_model"),
  anthropicKey: text("anthropic_key"),
  openaiKey: text("openai_key"),
  ...timestamps(),
});

export const slackChannels = pgTable(
  "slack_channels",
  {
    id: uuid().defaultRandom().primaryKey(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    name: text().notNull(),
    ...timestamps(),
  },
  (table) => [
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
    id: uuid().defaultRandom().primaryKey(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    messageTs: text("message_ts").notNull(),
    kind: text({ enum: ["ask", "followup"] }).notNull(),
    askId: uuid("ask_id").references(() => asks.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id").references(() => activities.id, {
      onDelete: "cascade",
    }),
    createdAt: timestamps().createdAt,
  },
  (table) => [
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
