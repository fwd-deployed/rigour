import { eq } from "drizzle-orm";
import {
  getCurrentWorkspaceId,
  resolveWorkspaceId,
  withActiveWorkspaceDb,
} from "@/db/workspaces";
import { getDb } from "@/db";
import { aiSettings } from "@/db/schema";
import { isHostedMode } from "../deployment-mode";
import { decryptToken } from "../token-encryption";
import { officialEndpoints } from "./http";

export const aiModes = ["managed", "byok", "ollama"] as const;
export const llmProviders = ["ollama", "anthropic", "openai", "mock"] as const;
export const embeddingsProviders = [
  "ollama",
  "openai",
  "mock",
  "none",
] as const;

export type AiMode = (typeof aiModes)[number];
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

async function readWorkspaceAiSettings() {
  if (!getDb()) {
    return { workspaceId: getCurrentWorkspaceId(), row: undefined };
  }
  return withActiveWorkspaceDb(async (db) => {
    const workspaceId = resolveWorkspaceId();
    const [row] = await db
      .select()
      .from(aiSettings)
      .where(eq(aiSettings.workspaceId, workspaceId));
    return { workspaceId, row };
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

function envProviders(hosted: boolean) {
  const env = process.env;
  const envLlm = oneOf(llmProviders, env.LLM_PROVIDER);
  const envEmbeddings = oneOf(embeddingsProviders, env.EMBEDDINGS_PROVIDER);
  if (hosted) {
    return {
      llm: {
        provider: envLlm && envLlm !== "ollama" ? envLlm : ("openai" as const),
        model: envLlm && envLlm !== "ollama" ? env.LLM_MODEL : undefined,
      },
      embeddings: {
        provider:
          envEmbeddings && envEmbeddings !== "ollama"
            ? envEmbeddings
            : ("openai" as const),
        model:
          envEmbeddings && envEmbeddings !== "ollama"
            ? env.EMBEDDINGS_MODEL
            : undefined,
      },
    };
  }
  return {
    llm: {
      provider: envLlm ?? ("ollama" as const),
      model: env.LLM_MODEL,
    },
    embeddings: {
      provider:
        envEmbeddings ??
        // Deployments configured before providers existed only set a key.
        (env.EMBEDDINGS_API_KEY ? ("openai" as const) : ("ollama" as const)),
      model: env.EMBEDDINGS_MODEL,
    },
  };
}

/** Whether a blank provider outside Ollama mode means Ollama. */
export function ollamaByDefault() {
  const env = envProviders(isHostedMode());
  return {
    llm: env.llm.provider === "ollama",
    embeddings: env.embeddings.provider === "ollama",
  };
}

export function decryptAiKey(
  value: string | null | undefined,
  workspaceId: string | undefined,
  name: string,
) {
  if (!value) return "";
  if (workspaceId) {
    try {
      return decryptToken(value, `ai:${workspaceId}:${name}`);
    } catch {
      // Fallback for keys encrypted before workspace-bound AAD.
    }
  }
  return decryptToken(value, `ai:${name}`);
}

function resolveMode(
  saved: typeof aiSettings.$inferSelect | undefined,
  hosted: boolean,
  env: ReturnType<typeof envProviders>,
): AiMode {
  if (saved?.mode) {
    if (hosted && saved.mode === "ollama") return "managed";
    return saved.mode;
  }
  if (hosted) {
    if (
      saved?.anthropicKey ||
      saved?.openaiKey ||
      saved?.llmProvider === "anthropic" ||
      saved?.llmProvider === "openai" ||
      saved?.embeddingsProvider === "openai"
    ) {
      return "byok";
    }
    return "managed";
  }
  if (
    saved?.llmProvider === "anthropic" ||
    saved?.llmProvider === "openai" ||
    saved?.embeddingsProvider === "openai" ||
    saved?.anthropicKey ||
    saved?.openaiKey
  ) {
    return "byok";
  }
  if (
    saved?.llmProvider === "ollama" ||
    saved?.embeddingsProvider === "ollama" ||
    env.llm.provider === "ollama"
  ) {
    return "ollama";
  }
  return "byok";
}

function isCustomWorkspaceUrl(
  value: string | null | undefined,
  official: string,
) {
  if (!value) return false;
  return value.trim().replace(/\/$/, "") !== official.replace(/\/$/, "");
}

export async function aiConfig() {
  const { workspaceId, row: rawSaved } = await readWorkspaceAiSettings();
  const hosted = isHostedMode();
  const env = envProviders(hosted);

  // In hosted mode, ignore legacy Ollama or custom base URL values on read so
  // /integrations can still load and let admins update migrated settings.
  const legacyOllamaLlm =
    rawSaved?.llmProvider === "ollama" ||
    (rawSaved?.mode === "ollama" && !rawSaved.llmProvider);
  const legacyOllamaEmbeddings =
    rawSaved?.embeddingsProvider === "ollama" ||
    (rawSaved?.mode === "ollama" && !rawSaved.embeddingsProvider);

  const saved =
    hosted && rawSaved
      ? {
          ...rawSaved,
          mode: rawSaved.mode === "ollama" ? null : rawSaved.mode,
          llmProvider:
            rawSaved.llmProvider === "ollama" ? null : rawSaved.llmProvider,
          llmModel: legacyOllamaLlm ? null : rawSaved.llmModel,
          embeddingsProvider:
            rawSaved.embeddingsProvider === "ollama"
              ? null
              : rawSaved.embeddingsProvider,
          embeddingsModel: legacyOllamaEmbeddings
            ? null
            : rawSaved.embeddingsModel,
          llmBaseUrl: null,
          embeddingsBaseUrl: null,
        }
      : rawSaved;

  const mode = resolveMode(saved, hosted, env);
  const stored = (value: string | null | undefined, name: string) =>
    decryptAiKey(value, workspaceId, name);

  const explicitOllama = saved?.mode === "ollama";
  const llm = explicitOllama
    ? choose(
        llmProviders,
        llmModels,
        {
          provider: "ollama",
          // Drop stale cloud model names if switching to Ollama mode without clearing them.
          model:
            saved?.llmProvider && saved.llmProvider !== "ollama"
              ? null
              : saved?.llmModel,
        },
        env.llm,
      )
    : choose(
        llmProviders,
        llmModels,
        {
          provider: mode === "managed" ? null : saved?.llmProvider,
          model: mode === "managed" ? null : saved?.llmModel,
        },
        env.llm,
      );

  const embeddings = explicitOllama
    ? choose(
        embeddingsProviders,
        embeddingModels,
        {
          provider: saved?.embeddingsProvider === "none" ? "none" : "ollama",
          model:
            saved?.embeddingsProvider &&
            saved.embeddingsProvider !== "ollama" &&
            saved.embeddingsProvider !== "none"
              ? null
              : saved?.embeddingsModel,
        },
        env.embeddings,
      )
    : choose(
        embeddingsProviders,
        embeddingModels,
        {
          provider:
            saved?.embeddingsProvider === "none"
              ? "none"
              : mode === "managed"
                ? null
                : saved?.embeddingsProvider,
          model: mode === "managed" ? null : saved?.embeddingsModel,
        },
        env.embeddings,
      );

  const llmBaseUrl =
    saved?.llmBaseUrl ||
    (llm.provider === "ollama"
      ? process.env.OLLAMA_BASE_URL
      : llm.provider === "openai"
        ? process.env.OPENAI_BASE_URL
        : undefined) ||
    undefined;

  const embeddingsBaseUrl =
    saved?.embeddingsBaseUrl ||
    (embeddings.provider === "ollama"
      ? process.env.OLLAMA_BASE_URL
      : embeddings.provider === "openai"
        ? process.env.EMBEDDINGS_BASE_URL || process.env.OPENAI_BASE_URL
        : undefined) ||
    undefined;

  const customWorkspaceAnthropicUrl =
    !legacyOllamaLlm &&
    llm.provider === "anthropic" &&
    isCustomWorkspaceUrl(rawSaved?.llmBaseUrl, officialEndpoints.anthropic);
  const customWorkspaceOpenaiUrl =
    !legacyOllamaLlm &&
    llm.provider === "openai" &&
    isCustomWorkspaceUrl(rawSaved?.llmBaseUrl, officialEndpoints.openai);
  const customWorkspaceEmbeddingsUrl =
    !legacyOllamaEmbeddings &&
    embeddings.provider === "openai" &&
    isCustomWorkspaceUrl(rawSaved?.embeddingsBaseUrl, officialEndpoints.openai);

  return {
    workspaceId,
    mode,
    llm: { ...llm, baseUrl: llmBaseUrl },
    embeddings: { ...embeddings, baseUrl: embeddingsBaseUrl },
    anthropicKey: () => {
      if (mode === "managed") return "";
      if (hosted && customWorkspaceAnthropicUrl) return "";
      const workspaceKey = stored(saved?.anthropicKey, "anthropic");
      if (hosted || customWorkspaceAnthropicUrl) return workspaceKey;
      return workspaceKey || process.env.ANTHROPIC_API_KEY || "";
    },
    openaiKey: () => {
      if (mode === "managed") return "";
      if (hosted && customWorkspaceOpenaiUrl) return "";
      const workspaceKey = stored(saved?.openaiKey, "openai");
      if (hosted || customWorkspaceOpenaiUrl) return workspaceKey;
      return workspaceKey || process.env.OPENAI_API_KEY || "";
    },
    // A custom embeddings endpoint never receives the operator's deployment key,
    // and in hosted mode a key saved for a custom endpoint is never sent to OpenAI.
    embeddingsKey: () => {
      if (mode === "managed") return "";
      if (hosted && customWorkspaceEmbeddingsUrl) return "";
      const workspaceKey = stored(saved?.openaiKey, "openai");
      if (hosted || customWorkspaceEmbeddingsUrl) return workspaceKey;
      if (!saved?.embeddingsBaseUrl && process.env.EMBEDDINGS_BASE_URL) {
        return process.env.EMBEDDINGS_API_KEY ?? "";
      }
      return (
        workspaceKey ||
        process.env.EMBEDDINGS_API_KEY ||
        process.env.OPENAI_API_KEY ||
        ""
      );
    },
  };
}

export type AiConfig = Awaited<ReturnType<typeof aiConfig>>;
