ALTER TABLE "accounts" ALTER COLUMN "domain" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "archived_at" timestamp with time zone;