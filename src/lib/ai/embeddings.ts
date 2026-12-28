import { createHash } from "node:crypto";
import { embeddingDimensions } from "@/db/schema";
import { getCurrentWorkspaceId } from "@/db/workspaces";
import { isHostedMode } from "../deployment-mode";
import { getExtensions } from "../extensions/registry";
import { aiConfig, type AiConfig } from "./config";
import { AiSecurityError, baseUrl, officialEndpoints, postJson } from "./http";

const batch = 100;

const openaiEndpoint = (configuredBaseUrl?: string) =>
  baseUrl(
    configuredBaseUrl ??
      (process.env.EMBEDDINGS_BASE_URL || process.env.OPENAI_BASE_URL),
    officialEndpoints.openai,
  );

// A deterministic bag of words, for tests and demos without a model.
export function mockEmbedding(text: string) {
  const vector = Array<number>(embeddingDimensions).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    vector[
      createHash("sha256").update(word).digest().readUInt32BE() %
        embeddingDimensions
    ] += 1;
  return vector;
}

async function request(
  config: AiConfig,
  input: string[],
): Promise<{ embeddings: number[][]; inputTokens?: number }> {
  const { provider, model, baseUrl: configuredBaseUrl } = config.embeddings;
  if (provider === "mock") return { embeddings: input.map(mockEmbedding) };
  if (provider === "ollama") {
    if (isHostedMode())
      throw new AiSecurityError("Ollama is not available in hosted mode.");
    const result = await postJson<{
      embeddings: number[][];
      prompt_eval_count?: number;
    }>(
      `${baseUrl(configuredBaseUrl ?? process.env.OLLAMA_BASE_URL, "http://127.0.0.1:11434")}/api/embed`,
      { model, input },
    );
    return {
      embeddings: result.embeddings,
      inputTokens: result.prompt_eval_count,
    };
  }
  const key = config.embeddingsKey();
  if (!key) throw new Error("No OpenAI API key is configured.");
  const result = await postJson<{
    data: { index: number; embedding: number[] }[];
    usage?: { prompt_tokens?: number; total_tokens?: number };
  }>(
    `${openaiEndpoint(configuredBaseUrl)}/embeddings`,
    { model, input },
    { Authorization: `Bearer ${key}` },
    20_000,
  );
  const vectors: number[][] = [];
  for (const { index, embedding } of result.data) vectors[index] = embedding;
  return {
    embeddings: vectors,
    inputTokens: result.usage?.prompt_tokens ?? result.usage?.total_tokens,
  };
}

// Zero padding leaves cosine distance unchanged, so smaller models fit the
// column. Only vectors from the same model are ever compared.
function fit(vector: number[] | undefined) {
  if (!vector?.length || vector.length > embeddingDimensions) return null;
  return [...vector, ...Array(embeddingDimensions - vector.length).fill(0)];
}

// `model` identifies which vectors are comparable; null when embeddings are
// off or unconfigured.
export function embeddingIdentity({ embeddings, embeddingsKey }: AiConfig) {
  const { provider, model, baseUrl: configuredBaseUrl } = embeddings;
  if (provider === "none" || (provider === "openai" && !embeddingsKey()))
    return null;
  if (provider === "ollama" && isHostedMode()) return null;
  const identity = `${provider}:${model}`;
  const defaultOllama = "http://127.0.0.1:11434";
  const url =
    provider === "openai"
      ? openaiEndpoint(configuredBaseUrl)
      : provider === "ollama"
        ? baseUrl(
            configuredBaseUrl ?? process.env.OLLAMA_BASE_URL,
            defaultOllama,
          )
        : null;
  if (
    !url ||
    (provider === "openai" && url === officialEndpoints.openai) ||
    (provider === "ollama" && url === defaultOllama)
  )
    return identity;
  // Another endpoint may serve a different model under the same name. Hashed
  // because a URL can carry credentials.
  return `${identity}@${createHash("sha256").update(url).digest("hex").slice(0, 8)}`;
}

// Returns a null vector per text when embeddings are off, capped, or the
// request fails, so content is still stored and searchable by keyword.
export async function embedTexts(texts: string[], loadConfig = aiConfig) {
  const vectors: (number[] | null)[] = texts.map(() => null);
  let model: string | null = null;
  try {
    const config = await loadConfig();
    const workspaceId = config.workspaceId ?? getCurrentWorkspaceId() ?? "";
    const ai = getExtensions().ai;
    const resolved = await ai.resolveConfig(workspaceId, config);
    model = embeddingIdentity(resolved);
    if (!model) return { model, vectors };
    const decision = await ai.authorize(workspaceId, "embeddings");
    if (!decision.allowed) return { model: null, vectors };

    let totalInputTokens = 0;
    let hasInputTokens = false;
    for (let start = 0; start < texts.length; start += batch) {
      const { embeddings: results, inputTokens } = await request(
        resolved,
        texts.slice(start, start + batch),
      );
      if (inputTokens !== undefined) {
        totalInputTokens += inputTokens;
        hasInputTokens = true;
      }
      results.forEach((vector, index) => {
        vectors[start + index] = fit(vector);
        if (vector.length > embeddingDimensions)
          console.error(
            `Embedding model returned ${vector.length} dimensions; the limit is ${embeddingDimensions}.`,
          );
      });
    }
    try {
      await ai.recordUsage(workspaceId, {
        kind: "embeddings",
        provider: resolved.embeddings.provider,
        model: resolved.embeddings.model,
        ...(hasInputTokens && { inputTokens: totalInputTokens }),
      });
    } catch (cause) {
      console.error(
        "Failed to record embeddings usage.",
        cause instanceof Error ? cause.message : "",
      );
    }
  } catch (cause) {
    console.error(
      "Embedding request failed.",
      cause instanceof Error ? cause.message : "",
    );
  }
  return { model, vectors };
}
