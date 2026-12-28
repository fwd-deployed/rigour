import { eq } from "drizzle-orm";
import { withActiveWorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";
import { getDb } from "@/db";
import { aiSettings } from "@/db/schema";
import { decryptToken } from "../token-encryption";

export const llmProviders = ["ollama", "anthropic", "openai", "mock"] as const;
export const embeddingsProviders = [
  "ollama",
  "openai",
  "mock",
  "none",
] as const;

export type LlmProvider = (typeof llmProviders)[number];
export type EmbeddingsProvider = (typeof embeddingsProviders)[number];

const llmModels: Record<LlmProvider, string> = {
  ollama: "llama3.2",
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4o-mini",
  mock: "mock",
};
const embeddingModels: Record<EmbeddingsProvider, string> = {
  ollama: "nomic-embed-text",
  openai: "text-embedding-3-small",
  mock: "mock",
  none: "",
};

export async function readAiSettings() {
  if (!getDb()) return undefined;
  return withActiveWorkspaceDb(async (db) => {
    const [row] = await db
      .select()
      .from(aiSettings)
      .where(eq(aiSettings.workspaceId, resolveWorkspaceId()));
    return row;
  });
}

function oneOf<T extends string>(
  values: readonly T[],
  value: string | undefined,
) {
  if (!value) return undefined;
  if (!values.includes(value as T))
    throw new Error(`Unknown AI provider "${value}".`);
  return value as T;
}

// Workspace settings override the environment.
function choose<T extends string>(
  providers: readonly T[],
  models: Record<T, string>,
  saved: { provider?: string | null; model?: string | null },
  env: { provider: T; model: string | undefined },
) {
  const provider = oneOf(providers, saved.provider ?? "") ?? env.provider;
  // The environment's model belongs to the environment's provider.
  const model =
    saved.model || (provider === env.provider && env.model) || models[provider];
  return { provider, model };
}

function envProviders() {
  const env = process.env;
  return {
    llm: {
      provider: oneOf(llmProviders, env.LLM_PROVIDER) ?? ("ollama" as const),
      model: env.LLM_MODEL,
    },
    embeddings: {
      provider:
        oneOf(embeddingsProviders, env.EMBEDDINGS_PROVIDER) ??
        // Deployments configured before providers existed only set a key.
        (env.EMBEDDINGS_API_KEY ? ("openai" as const) : ("ollama" as const)),
      model: env.EMBEDDINGS_MODEL,
    },
  };
}

export async function aiConfig() {
  const saved = await readAiSettings();
  const env = envProviders();
  const stored = (value: string | null | undefined, name: string) =>
    value ? decryptToken(value, `ai:${name}`) : "";
  return {
    llm: choose(
      llmProviders,
      llmModels,
      { provider: saved?.llmProvider, model: saved?.llmModel },
      env.llm,
    ),
    embeddings: choose(
      embeddingsProviders,
      embeddingModels,
      { provider: saved?.embeddingsProvider, model: saved?.embeddingsModel },
      env.embeddings,
    ),
    anthropicKey: () =>
      stored(saved?.anthropicKey, "anthropic") ||
      process.env.ANTHROPIC_API_KEY ||
      "",
    openaiKey: () =>
      stored(saved?.openaiKey, "openai") || process.env.OPENAI_API_KEY || "",
    // A custom embeddings endpoint only ever receives its own key.
    embeddingsKey: () =>
      process.env.EMBEDDINGS_BASE_URL
        ? (process.env.EMBEDDINGS_API_KEY ?? "")
        : stored(saved?.openaiKey, "openai") ||
          process.env.EMBEDDINGS_API_KEY ||
          process.env.OPENAI_API_KEY ||
          "",
  };
}

export type AiConfig = Awaited<ReturnType<typeof aiConfig>>;
