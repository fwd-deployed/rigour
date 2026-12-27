ALTER TYPE "public"."deployment_stage" RENAME TO "use_case_stage";--> statement-breakpoint
ALTER TABLE "deployments" RENAME TO "use_cases";--> statement-breakpoint
ALTER TABLE "use_cases" RENAME CONSTRAINT "deployments_pkey" TO "use_cases_pkey";--> statement-breakpoint
ALTER TABLE "activities" RENAME COLUMN "deployment_id" TO "use_case_id";--> statement-breakpoint
ALTER TABLE "asks" RENAME COLUMN "deployment_id" TO "use_case_id";--> statement-breakpoint
ALTER TABLE "context_chunks" RENAME COLUMN "deployment_id" TO "use_case_id";--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_deployment_id_deployments_id_fk";
--> statement-breakpoint
ALTER TABLE "asks" DROP CONSTRAINT "asks_deployment_id_deployments_id_fk";
--> statement-breakpoint
ALTER TABLE "context_chunks" DROP CONSTRAINT "context_chunks_deployment_id_deployments_id_fk";
--> statement-breakpoint
ALTER TABLE "use_cases" DROP CONSTRAINT "deployments_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "use_cases" DROP CONSTRAINT "deployments_fde_owner_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "activities_deployment_idx";--> statement-breakpoint
DROP INDEX "asks_deployment_idx";--> statement-breakpoint
DROP INDEX "context_chunks_deployment_idx";--> statement-breakpoint
DROP INDEX "deployments_account_idx";--> statement-breakpoint
DROP INDEX "deployments_fde_owner_idx";--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_use_case_id_use_cases_id_fk" FOREIGN KEY ("use_case_id") REFERENCES "public"."use_cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asks" ADD CONSTRAINT "asks_use_case_id_use_cases_id_fk" FOREIGN KEY ("use_case_id") REFERENCES "public"."use_cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_chunks" ADD CONSTRAINT "context_chunks_use_case_id_use_cases_id_fk" FOREIGN KEY ("use_case_id") REFERENCES "public"."use_cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_fde_owner_id_users_id_fk" FOREIGN KEY ("fde_owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_use_case_idx" ON "activities" USING btree ("use_case_id");--> statement-breakpoint
CREATE INDEX "asks_use_case_idx" ON "asks" USING btree ("use_case_id");--> statement-breakpoint
CREATE INDEX "context_chunks_use_case_idx" ON "context_chunks" USING btree ("use_case_id");--> statement-breakpoint
CREATE INDEX "use_cases_account_idx" ON "use_cases" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "use_cases_fde_owner_idx" ON "use_cases" USING btree ("fde_owner_id");