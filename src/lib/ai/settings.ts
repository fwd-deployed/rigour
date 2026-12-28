import { getDb } from "@/db";
import { aiSettings } from "@/db/schema";
import {
  resolveWorkspaceId,
  withActiveWorkspaceDb,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import { isHostedMode } from "../deployment-mode";
import { getExtensions } from "../extensions/registry";
import { encryptToken } from "../token-encryption";
import {
  aiConfig,
  aiModes,
  embeddingsProviders,
  llmProviders,
  ollamaByDefault,
  readAiSettings,
  type AiMode,
} from "./config";
import { embeddingIdentity } from "./embeddings";
import { AiSecurityError, parseAiUrl } from "./http";
import { getReembedStatus } from "./reembed";

export class SettingsError extends Error {}

function runInWorkspace<T>(
  workspaceId: string | undefined,
  fn: (db: WorkspaceDb) => Promise<T>,
) {
  return workspaceId
    ? withWorkspaceDb(workspaceId, fn)
    : withActiveWorkspaceDb(fn);
}

// Never returns a key, only whether one is available.
export async function getAiSettings(workspaceId?: string) {
  const run = async () => {
    const [saved, config] = await Promise.all([readAiSettings(), aiConfig()]);
    const activeWorkspaceId = config.workspaceId ?? workspaceId ?? "";
    const resolved = await getExtensions().ai.resolveConfig(
      activeWorkspaceId,
      config,
    );
    const hosted = isHostedMode();
    const legacyOllamaLlm =
      saved?.llmProvider === "ollama" ||
      (saved?.mode === "ollama" && !saved.llmProvider);
    const legacyOllamaEmbeddings =
      saved?.embeddingsProvider === "ollama" ||
      (saved?.mode === "ollama" && !saved.embeddingsProvider);
    return {
      hosted,
      mode: hosted && saved?.mode === "ollama" ? "" : (saved?.mode ?? ""),
      activeMode: resolved.mode,
      ollamaByDefault: ollamaByDefault(),
      llmProvider:
        hosted && saved?.llmProvider === "ollama"
          ? ""
          : (saved?.llmProvider ?? ""),
      llmModel: hosted && legacyOllamaLlm ? "" : (saved?.llmModel ?? ""),
      llmBaseUrl: hosted ? "" : (saved?.llmBaseUrl ?? ""),
      embeddingsProvider:
        hosted && saved?.embeddingsProvider === "ollama"
          ? ""
          : (saved?.embeddingsProvider ?? ""),
      embeddingsModel:
        hosted && legacyOllamaEmbeddings ? "" : (saved?.embeddingsModel ?? ""),
      embeddingsBaseUrl: hosted ? "" : (saved?.embeddingsBaseUrl ?? ""),
      active: {
        llm: { provider: resolved.llm.provider, model: resolved.llm.model },
        embeddings: {
          provider: resolved.embeddings.provider,
          model: resolved.embeddings.model,
        },
      },
      keys: {
        anthropic: {
          saved: Boolean(saved?.anthropicKey),
          environment: !hosted && Boolean(process.env.ANTHROPIC_API_KEY),
        },
        openai: {
          saved: Boolean(saved?.openaiKey),
          environment: !hosted && Boolean(process.env.OPENAI_API_KEY),
        },
      },
      reembed: activeWorkspaceId ? getReembedStatus(activeWorkspaceId) : null,
    };
  };
  return workspaceId && getDb() ? withWorkspaceDb(workspaceId, run) : run();
}

function text(value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 500)
    throw new SettingsError("Invalid AI settings.");
  return value.trim() || null;
}

function modeValue(value: unknown, hosted: boolean): AiMode | null {
  const name = text(value);
  if (!name) return null;
  if (!aiModes.includes(name as AiMode))
    throw new SettingsError("Unknown AI mode.");
  if (hosted && name === "ollama")
    throw new SettingsError(
      "Ollama is only available in self-hosted deployments.",
    );
  return name as AiMode;
}

function provider(value: unknown, allowed: readonly string[], hosted: boolean) {
  const name = text(value);
  // The mock is a test seam, chosen only through the environment.
  if (name && (name === "mock" || !allowed.includes(name)))
    throw new SettingsError("Unknown AI provider.");
  if (hosted && name === "ollama")
    throw new SettingsError(
      "Ollama is only available in self-hosted deployments.",
    );
  return name;
}

function customBaseUrl(value: unknown, hosted: boolean) {
  const url = text(value);
  if (!url) return null;
  if (hosted)
    throw new SettingsError(
      "Custom AI base URLs are not allowed in hosted mode.",
    );
  try {
    return parseAiUrl(url).href.replace(/\/$/, "");
  } catch (cause) {
    throw new SettingsError(
      cause instanceof AiSecurityError ? cause.message : "Invalid AI base URL.",
    );
  }
}

// An omitted or empty key keeps the saved one; null removes it.
function key(value: unknown, workspaceId: string, name: string) {
  if (value === null) return null;
  const secret = text(value);
  if (!secret) return undefined;
  try {
    return encryptToken(secret, `ai:${workspaceId}:${name}`);
  } catch {
    throw new SettingsError(
      "Configure INTEGRATION_ENCRYPTION_KEYS or INTEGRATION_ENCRYPTION_KEY to store API keys, or set the API key in the environment.",
    );
  }
}

async function currentEmbeddingModel() {
  try {
    const config = await aiConfig();
    const resolved = await getExtensions().ai.resolveConfig(
      config.workspaceId ?? "",
      config,
    );
    return embeddingIdentity(resolved);
  } catch {
    return null;
  }
}

export async function saveAiSettings(
  input: Record<string, unknown>,
  targetWorkspaceId?: string,
) {
  const hosted = isHostedMode();
  if (hosted) {
    for (const field of [
      "baseUrl",
      "llmBaseUrl",
      "embeddingsBaseUrl",
      "openaiBaseUrl",
      "ollamaBaseUrl",
    ]) {
      if (text(input[field])) {
        throw new SettingsError(
          "Custom AI base URLs are not allowed in hosted mode.",
        );
      }
    }
  }

  return runInWorkspace(targetWorkspaceId, async (db) => {
    const workspaceId = resolveWorkspaceId();
    const previousModel = await currentEmbeddingModel();

    const parsedMode = modeValue(input.mode, hosted);
    const llmProvider = provider(input.llmProvider, llmProviders, hosted);
    const embeddingsProvider = provider(
      input.embeddingsProvider,
      embeddingsProviders,
      hosted,
    );
    const llmBaseUrl = customBaseUrl(input.llmBaseUrl ?? input.baseUrl, hosted);
    const embeddingsBaseUrl = customBaseUrl(input.embeddingsBaseUrl, hosted);
    const anthropicKey = key(input.anthropicApiKey, workspaceId, "anthropic");
    const openaiKey = key(input.openaiApiKey, workspaceId, "openai");

    const values = {
      mode: parsedMode,
      llmProvider,
      llmModel: text(input.llmModel),
      llmBaseUrl,
      embeddingsProvider,
      embeddingsModel: text(input.embeddingsModel),
      embeddingsBaseUrl,
      ...(anthropicKey !== undefined && { anthropicKey }),
      ...(openaiKey !== undefined && { openaiKey }),
      updatedAt: new Date(),
    };
    await db
      .insert(aiSettings)
      .values({ workspaceId, ...values })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set: values });

    const nextModel = await currentEmbeddingModel();
    return {
      workspaceId,
      reembedTriggered: Boolean(nextModel && nextModel !== previousModel),
      targetModel: nextModel,
    };
  });
}
