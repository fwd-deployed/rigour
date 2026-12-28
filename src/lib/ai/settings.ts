import { aiSettings } from "@/db/schema";
import { withActiveWorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";
import { encryptToken } from "../token-encryption";
import {
  aiConfig,
  embeddingsProviders,
  llmProviders,
  readAiSettings,
} from "./config";

export class SettingsError extends Error {}

// Never returns a key, only whether one is available.
export async function getAiSettings() {
  const [saved, config] = await Promise.all([readAiSettings(), aiConfig()]);
  return {
    llmProvider: saved?.llmProvider ?? "",
    llmModel: saved?.llmModel ?? "",
    embeddingsProvider: saved?.embeddingsProvider ?? "",
    embeddingsModel: saved?.embeddingsModel ?? "",
    active: { llm: config.llm, embeddings: config.embeddings },
    keys: {
      anthropic: {
        saved: Boolean(saved?.anthropicKey),
        environment: Boolean(process.env.ANTHROPIC_API_KEY),
      },
      openai: {
        saved: Boolean(saved?.openaiKey),
        environment: Boolean(process.env.OPENAI_API_KEY),
      },
    },
  };
}

function text(value: unknown) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 500)
    throw new SettingsError("Invalid AI settings.");
  return value.trim() || null;
}

function provider(value: unknown, allowed: readonly string[]) {
  const name = text(value);
  // The mock is a test seam, chosen only through the environment.
  if (name && (name === "mock" || !allowed.includes(name)))
    throw new SettingsError("Unknown AI provider.");
  return name;
}

// An omitted or empty key keeps the saved one; null removes it.
function key(value: unknown, name: string) {
  if (value === null) return null;
  const secret = text(value);
  if (!secret) return undefined;
  try {
    return encryptToken(secret, `ai:${name}`);
  } catch {
    throw new SettingsError(
      "Set INTEGRATION_ENCRYPTION_KEY to store API keys, or set the key in the environment.",
    );
  }
}

export async function saveAiSettings(input: Record<string, unknown>) {
  return withActiveWorkspaceDb(async (db) => {
    const values = {
      llmProvider: provider(input.llmProvider, llmProviders),
      llmModel: text(input.llmModel),
      embeddingsProvider: provider(
        input.embeddingsProvider,
        embeddingsProviders,
      ),
      embeddingsModel: text(input.embeddingsModel),
      anthropicKey: key(input.anthropicApiKey, "anthropic"),
      openaiKey: key(input.openaiApiKey, "openai"),
      updatedAt: new Date(),
    };
    await db
      .insert(aiSettings)
      .values({ workspaceId: resolveWorkspaceId(), ...values })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set: values });
  });
}
