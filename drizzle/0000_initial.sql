CREATE TYPE "public"."account_health" AS ENUM('Green', 'Yellow', 'Red');--> statement-breakpoint
CREATE TYPE "public"."account_tier" AS ENUM('Enterprise', 'Mid-Market', 'Startup');--> statement-breakpoint
CREATE TYPE "public"."activity_kind" AS ENUM('Call', 'Slack Decision', 'Milestone', 'Note', 'Follow-up');--> statement-breakpoint
CREATE TYPE "public"."ask_kind" AS ENUM('Delivery Task', 'Blocker', 'Product Feedback', 'Integration Promise');--> statement-breakpoint
CREATE TYPE "public"."ask_priority" AS ENUM('P0', 'P1', 'P2');--> statement-breakpoint
CREATE TYPE "public"."ask_status" AS ENUM('Open', 'In Progress', 'Blocked', 'Done', 'Won''t Do');--> statement-breakpoint
CREATE TYPE "public"."ask_waiting_on" AS ENUM('FDE', 'Customer', 'Core Product');--> statement-breakpoint
CREATE TYPE "public"."contact_persona" AS ENUM('Champion', 'Technical Lead', 'Exec Sponsor', 'Operator');--> statement-breakpoint
CREATE TYPE "public"."deployment_stage" AS ENUM('Scoping', 'Validation', 'Building', 'Live', 'Handover', 'Paused');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"domain" text NOT NULL,
	"tier" "account_tier" NOT NULL,
	"arr" integer,
	"health" "account_health" DEFAULT 'Green' NOT NULL,
	"fde_owner_id" uuid NOT NULL,
	"partner_owner" text,
	"slack_channel_url" text,
	"docs_url" text,
	"environment_notes" text,
	"last_activity_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"deployment_id" uuid,
	"ask_id" uuid,
	"kind" "activity_kind" NOT NULL,
	"summary" text NOT NULL,
	"author_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"deployment_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"kind" "ask_kind" NOT NULL,
	"waiting_on" "ask_waiting_on" NOT NULL,
	"status" "ask_status" NOT NULL,
	"priority" "ask_priority" NOT NULL,
	"external_url" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"role_title" text,
	"persona" "contact_persona" NOT NULL,
	"comms_channel" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"title" text NOT NULL,
	"stage" "deployment_stage" NOT NULL,
	"target_go_live_date" date,
	"success_criteria" text,
	"promised_integrations" text,
	"compliance_notes" text,
	"repo_url" text,
	"tracker_url" text,
	"fde_owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_fde_owner_id_users_id_fk" FOREIGN KEY ("fde_owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_deployment_id_deployments_id_fk" FOREIGN KEY ("deployment_id") REFERENCES "public"."deployments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_ask_id_asks_id_fk" FOREIGN KEY ("ask_id") REFERENCES "public"."asks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_deployment_id_deployments_id_fk" FOREIGN KEY ("deployment_id") REFERENCES "public"."deployments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_fde_owner_id_users_id_fk" FOREIGN KEY ("fde_owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_fde_owner_idx" ON "accounts" USING btree ("fde_owner_id");--> statement-breakpoint
CREATE INDEX "activities_account_occurred_idx" ON "activities" USING btree ("account_id","occurred_at");--> statement-breakpoint
CREATE INDEX "activities_deployment_idx" ON "activities" USING btree ("deployment_id");--> statement-breakpoint
CREATE INDEX "activities_ask_idx" ON "activities" USING btree ("ask_id");--> statement-breakpoint
CREATE INDEX "activities_author_idx" ON "activities" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "asks_account_idx" ON "asks" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "asks_deployment_idx" ON "asks" USING btree ("deployment_id");--> statement-breakpoint
CREATE INDEX "contacts_account_idx" ON "contacts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "deployments_account_idx" ON "deployments" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "deployments_fde_owner_idx" ON "deployments" USING btree ("fde_owner_id");