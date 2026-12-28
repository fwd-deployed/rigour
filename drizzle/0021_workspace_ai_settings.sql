CREATE TYPE "public"."ai_mode" AS ENUM('managed', 'byok', 'ollama');--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "mode" "ai_mode";--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "llm_base_url" text;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "embeddings_base_url" text;--> statement-breakpoint
UPDATE "ai_settings"
SET "mode" = CASE
  WHEN "anthropic_key" IS NOT NULL
    OR "openai_key" IS NOT NULL
    OR "llm_provider" IN ('anthropic', 'openai')
    OR "embeddings_provider" = 'openai'
  THEN 'byok'::"ai_mode"
  WHEN "llm_provider" = 'ollama'
    AND ("embeddings_provider" IN ('ollama', 'none'))
  THEN 'ollama'::"ai_mode"
  ELSE NULL
END
WHERE "mode" IS NULL;