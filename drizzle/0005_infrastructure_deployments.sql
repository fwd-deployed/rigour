CREATE TYPE "public"."cloud_provider" AS ENUM('AWS', 'GCP', 'Azure', 'On-Prem', 'Other');--> statement-breakpoint
CREATE TYPE "public"."deployment_environment" AS ENUM('Production', 'Staging', 'Sandbox');--> statement-breakpoint
CREATE TYPE "public"."deployment_status" AS ENUM('Provisioning', 'Active', 'Degraded', 'Decommissioned');--> statement-breakpoint
CREATE TYPE "public"."deployment_type" AS ENUM('SaaS', 'Dedicated SaaS', 'Self-Hosted / VPC', 'On-Prem / Air-Gapped');--> statement-breakpoint
CREATE TABLE "deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"deployment_type" "deployment_type" NOT NULL,
	"environment" "deployment_environment" NOT NULL,
	"status" "deployment_status" NOT NULL,
	"cloud_provider" "cloud_provider" NOT NULL,
	"region" text,
	"networking_stack" text,
	"connectors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"security_and_compliance_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "use_cases" ADD COLUMN "deployment_id" uuid;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deployments_account_idx" ON "deployments" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "use_cases" ADD CONSTRAINT "use_cases_deployment_id_deployments_id_fk" FOREIGN KEY ("deployment_id") REFERENCES "public"."deployments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "use_cases_deployment_idx" ON "use_cases" USING btree ("deployment_id");