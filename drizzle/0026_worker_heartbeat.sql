CREATE TABLE "worker_heartbeat" (
	"id" integer PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "worker_heartbeat_singleton" CHECK ("worker_heartbeat"."id" = 1)
);
--> statement-breakpoint
REVOKE ALL ON TABLE "worker_heartbeat" FROM rigour_app;
--> statement-breakpoint
GRANT SELECT ON TABLE "worker_heartbeat" TO rigour_app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA drizzle TO rigour_app;
--> statement-breakpoint
GRANT SELECT (created_at) ON TABLE drizzle.__drizzle_migrations TO rigour_app;