CREATE TYPE "public"."background_job_kind" AS ENUM('slack_event', 'slack_sync', 'calendar_sync', 'context_index', 'pattern_clustering', 'pre_call_briefs', 'monday_triage');--> statement-breakpoint
CREATE TYPE "public"."background_job_state" AS ENUM('queued', 'running', 'succeeded', 'dead_letter');--> statement-breakpoint
CREATE TABLE "background_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "background_job_kind" NOT NULL,
	"payload" jsonb NOT NULL,
	"state" "background_job_state" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"last_error" text,
	"active_key" text,
	"schedule_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "background_jobs_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "background_jobs_workspace_id_schedule_key_unique" UNIQUE("workspace_id","schedule_key"),
	CONSTRAINT "background_jobs_attempts_check" CHECK ("background_jobs"."attempts" BETWEEN 0 AND "background_jobs"."max_attempts" AND "background_jobs"."max_attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"workspace_id" uuid NOT NULL,
	"job_id" uuid PRIMARY KEY NOT NULL,
	"integration_key" text NOT NULL,
	"summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"delivery_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_deliveries_workspace_id_provider_delivery_id_pk" PRIMARY KEY("workspace_id","provider","delivery_id")
);
--> statement-breakpoint
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_workspace_job_id_fk" FOREIGN KEY ("workspace_id","job_id") REFERENCES "public"."background_jobs"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "background_jobs_active_key_idx" ON "background_jobs" USING btree ("workspace_id","active_key") WHERE "background_jobs"."state" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "background_jobs_available_idx" ON "background_jobs" USING btree ("workspace_id","available_at","id") WHERE "background_jobs"."state" = 'queued';--> statement-breakpoint
CREATE INDEX "background_jobs_lease_idx" ON "background_jobs" USING btree ("workspace_id","locked_until") WHERE "background_jobs"."state" = 'running';--> statement-breakpoint
CREATE INDEX "sync_runs_integration_idx" ON "sync_runs" USING btree ("workspace_id","integration_key","created_at" DESC NULLS LAST,"job_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON background_jobs, webhook_deliveries, sync_runs TO rigour_app;
--> statement-breakpoint
DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY['background_jobs', 'webhook_deliveries', 'sync_runs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON public.%I
        USING (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)
        WITH CHECK (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)',
      tenant_table
    );
  END LOOP;
END $$;