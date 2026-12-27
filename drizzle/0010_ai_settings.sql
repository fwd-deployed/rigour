CREATE TABLE "ai_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"llm_provider" text,
	"llm_model" text,
	"embeddings_provider" text,
	"embeddings_model" text,
	"anthropic_key" text,
	"openai_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
UPDATE "context_chunks" SET "embedding_model" = 'openai:' || "embedding_model" WHERE "embedding_model" IS NOT NULL;
