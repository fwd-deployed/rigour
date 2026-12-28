CREATE TYPE "public"."workspace_role" AS ENUM('owner', 'admin', 'member', 'viewer');
--> statement-breakpoint
CREATE TABLE "workspace_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "workspace_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_members_workspace_id_user_id_unique" UNIQUE("workspace_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
INSERT INTO "workspaces" ("name", "slug")
VALUES ('Default', 'default') ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "workspace_members" ("workspace_id", "user_id", "role")
SELECT w."id", u."id",
  (CASE WHEN row_number() OVER (
    ORDER BY CASE WHEN u."password_hash" <> '!' THEN 0 ELSE 1 END,
      u."created_at", u."id"
  ) = 1
    THEN 'owner' ELSE 'member' END)::"workspace_role"
FROM "users" u CROSS JOIN "workspaces" w
WHERE w."slug" = 'default';
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "call_closeouts" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "closeout_items" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "context_chunks" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "context_sources" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "integration_connections" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "pattern_runs" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "slack_captures" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "slack_channels" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "slack_deliveries" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "use_cases" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "connection_id" uuid;
--> statement-breakpoint
UPDATE "accounts" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "activities" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "ai_settings" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "api_tokens" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "asks" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "calendar_events" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "call_closeouts" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "closeout_items" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "contacts" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "context_chunks" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "context_sources" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "deployments" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "integration_connections" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "pattern_runs" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "slack_captures" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "slack_channels" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "slack_deliveries" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
UPDATE "use_cases" SET "workspace_id" = (SELECT "id" FROM "workspaces" WHERE "slug" = 'default');
--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "activities" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_settings" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "api_tokens" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "asks" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "calendar_events" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "call_closeouts" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "closeout_items" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "context_chunks" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "context_sources" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "deployments" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "integration_connections" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "pattern_runs" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "slack_captures" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "slack_channels" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "slack_deliveries" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "use_cases" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "accounts" DROP CONSTRAINT "accounts_domain_unique";
--> statement-breakpoint
ALTER TABLE "calendar_events" DROP CONSTRAINT "calendar_events_external_id_unique";
--> statement-breakpoint
ALTER TABLE "call_closeouts" DROP CONSTRAINT "call_closeouts_key_unique";
--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_use_case_id_use_cases_id_fk";
--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_ask_id_asks_id_fk";
--> statement-breakpoint
ALTER TABLE "asks" DROP CONSTRAINT "asks_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "asks" DROP CONSTRAINT "asks_use_case_id_use_cases_id_fk";
--> statement-breakpoint
ALTER TABLE "calendar_events" DROP CONSTRAINT "calendar_events_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "calendar_events" DROP CONSTRAINT "calendar_events_use_case_id_use_cases_id_fk";
--> statement-breakpoint
ALTER TABLE "call_closeouts" DROP CONSTRAINT "call_closeouts_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "closeout_items" DROP CONSTRAINT "closeout_items_closeout_id_call_closeouts_id_fk";
--> statement-breakpoint
ALTER TABLE "contacts" DROP CONSTRAINT "contacts_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "context_chunks" DROP CONSTRAINT "context_chunks_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "context_chunks" DROP CONSTRAINT "context_chunks_use_case_id_use_cases_id_fk";
--> statement-breakpoint
ALTER TABLE "context_chunks" DROP CONSTRAINT "context_chunks_connection_id_integration_connections_id_fk";
--> statement-breakpoint
ALTER TABLE "context_sources" DROP CONSTRAINT "context_sources_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "deployments" DROP CONSTRAINT "deployments_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "slack_captures" DROP CONSTRAINT "slack_captures_connection_id_integration_connections_id_fk";
--> statement-breakpoint
ALTER TABLE "slack_captures" DROP CONSTRAINT "slack_captures_ask_id_asks_id_fk";
--> statement-breakpoint
ALTER TABLE "slack_captures" DROP CONSTRAINT "slack_captures_activity_id_activities_id_fk";
--> statement-breakpoint
ALTER TABLE "slack_channels" DROP CONSTRAINT "slack_channels_connection_id_integration_connections_id_fk";
--> statement-breakpoint
ALTER TABLE "slack_channels" DROP CONSTRAINT "slack_channels_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "use_cases" DROP CONSTRAINT "use_cases_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "use_cases" DROP CONSTRAINT "use_cases_deployment_id_deployments_id_fk";
--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "id", ADD PRIMARY KEY ("workspace_id");
--> statement-breakpoint
ALTER TABLE "slack_deliveries" DROP CONSTRAINT "slack_deliveries_pkey",
  ADD CONSTRAINT "slack_deliveries_workspace_id_key_pk" PRIMARY KEY ("workspace_id", "key");
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_workspace_id_domain_unique" UNIQUE("workspace_id","domain");
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_id_connection_id_external_id_unique" UNIQUE NULLS NOT DISTINCT("workspace_id","connection_id","external_id");
--> statement-breakpoint
ALTER TABLE "call_closeouts" ADD CONSTRAINT "call_closeouts_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "call_closeouts" ADD CONSTRAINT "call_closeouts_workspace_id_key_unique" UNIQUE("workspace_id","key");
--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_workspace_id_id_unique" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_use_case_id_fk" FOREIGN KEY ("workspace_id","use_case_id") REFERENCES "public"."use_cases"("workspace_id","id") ON DELETE set null ("use_case_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_ask_id_fk" FOREIGN KEY ("workspace_id","ask_id") REFERENCES "public"."asks"("workspace_id","id") ON DELETE set null ("ask_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_workspace_use_case_id_fk" FOREIGN KEY ("workspace_id","use_case_id") REFERENCES "public"."use_cases"("workspace_id","id") ON DELETE set null ("use_case_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_use_case_id_fk" FOREIGN KEY ("workspace_id","use_case_id") REFERENCES "public"."use_cases"("workspace_id","id") ON DELETE set null ("use_case_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_workspace_connection_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."integration_connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "call_closeouts" ADD CONSTRAINT "call_closeouts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "call_closeouts" ADD CONSTRAINT "call_closeouts_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "closeout_items" ADD CONSTRAINT "closeout_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "closeout_items" ADD CONSTRAINT "closeout_items_workspace_closeout_id_fk" FOREIGN KEY ("workspace_id","closeout_id") REFERENCES "public"."call_closeouts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_chunks" ADD CONSTRAINT "context_chunks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_chunks" ADD CONSTRAINT "context_chunks_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_chunks" ADD CONSTRAINT "context_chunks_workspace_use_case_id_fk" FOREIGN KEY ("workspace_id","use_case_id") REFERENCES "public"."use_cases"("workspace_id","id") ON DELETE set null ("use_case_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_chunks" ADD CONSTRAINT "context_chunks_workspace_connection_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."integration_connections"("workspace_id","id") ON DELETE set null ("connection_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_sources" ADD CONSTRAINT "context_sources_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "context_sources" ADD CONSTRAINT "context_sources_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pattern_runs" ADD CONSTRAINT "pattern_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_captures" ADD CONSTRAINT "slack_captures_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_captures" ADD CONSTRAINT "slack_captures_workspace_connection_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."integration_connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_captures" ADD CONSTRAINT "slack_captures_workspace_ask_id_fk" FOREIGN KEY ("workspace_id","ask_id") REFERENCES "public"."asks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_captures" ADD CONSTRAINT "slack_captures_workspace_activity_id_fk" FOREIGN KEY ("workspace_id","activity_id") REFERENCES "public"."activities"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_channels" ADD CONSTRAINT "slack_channels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_channels" ADD CONSTRAINT "slack_channels_workspace_connection_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."integration_connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_channels" ADD CONSTRAINT "slack_channels_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slack_deliveries" ADD CONSTRAINT "slack_deliveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_workspace_account_id_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_workspace_deployment_id_fk" FOREIGN KEY ("workspace_id","deployment_id") REFERENCES "public"."deployments"("workspace_id","id") ON DELETE set null ("deployment_id") ON UPDATE no action;