import { createHash } from "node:crypto";
import { embeddingDimensions } from "@/db/schema";
import { aiConfig, type AiConfig } from "./config";
import { baseUrl, postJson } from "./http";

const batch = 100;
const openaiUrl = "https://api.openai.com/v1";

const openaiEndpoint = () =>
  baseUrl(
    process.env.EMBEDDINGS_BASE_URL || process.env.OPENAI_BASE_URL,
    openaiUrl,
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

async function request(config: AiConfig, input: string[]) {
  const { provider, model } = config.embeddings;
  if (provider === "mock") return input.map(mockEmbedding);
  if (provider === "ollama") {
    const { embeddings } = await postJson<{ embeddings: number[][] }>(
      `${baseUrl(process.env.OLLAMA_BASE_URL, "http://127.0.0.1:11434")}/api/embed`,
      { model, input },
    );
    return embeddings;
  }
  const key = config.embeddingsKey();
  if (!key) throw new Error("No OpenAI API key is configured.");
  const { data } = await postJson<{
    data: { index: number; embedding: number[] }[];
  }>(
    `${openaiEndpoint()}/embeddings`,
    { model, input },
    { Authorization: `Bearer ${key}` },
    20_000,
  );
  const vectors: number[][] = [];
  for (const { index, embedding } of data) vectors[index] = embedding;
  return vectors;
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
  const { provider, model } = embeddings;
  if (provider === "none" || (provider === "openai" && !embeddingsKey()))
    return null;
  const identity = `${provider}:${model}`;
  const url = provider === "openai" && openaiEndpoint();
  if (!url || url === openaiUrl) return identity;
  // Another endpoint may serve a different model under the same name. Hashed
  // because a URL can carry credentials.
  return `${identity}@${createHash("sha256").update(url).digest("hex").slice(0, 8)}`;
}

// Returns a null vector per text when embeddings are off or the request fails,
// so content is still stored for keyword search.
export async function embedTexts(texts: string[], loadConfig = aiConfig) {
  const vectors: (number[] | null)[] = texts.map(() => null);
  let model: string | null = null;
  try {
    const config = await loadConfig();
    model = embeddingIdentity(config);
    if (!model) return { model, vectors };
    for (let start = 0; start < texts.length; start += batch) {
      const results = await request(config, texts.slice(start, start + batch));
      results.forEach((vector, index) => {
        vectors[start + index] = fit(vector);
        if (vector.length > embeddingDimensions)
          console.error(
            `Embedding model returned ${vector.length} dimensions; the limit is ${embeddingDimensions}.`,
          );
      });
    }
  } catch (cause) {
    console.error(
      "Embedding request failed.",
      cause instanceof Error ? cause.message : "",
    );
  }
  return { model, vectors };
}
