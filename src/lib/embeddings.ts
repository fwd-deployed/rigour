import { embeddingDimensions } from "@/db/schema";

const batch = 100;

export function embeddingModel() {
  return process.env.EMBEDDINGS_MODEL || "text-embedding-3-small";
}

// Returns null per text when embeddings are not configured or the request
// fails, so content is still stored for keyword search.
export async function embedTexts(texts: string[]) {
  const key = process.env.EMBEDDINGS_API_KEY;
  const results: (number[] | null)[] = texts.map(() => null);
  if (!key) return results;
  const base = process.env.EMBEDDINGS_BASE_URL || "https://api.openai.com/v1";

  try {
    for (let start = 0; start < texts.length; start += batch) {
      const response = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: embeddingModel(),
          input: texts.slice(start, start + batch),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { data } = (await response.json()) as {
        data: { index: number; embedding: number[] }[];
      };
      for (const { index, embedding } of data)
        if (embedding.length === embeddingDimensions)
          results[start + index] = embedding;
    }
  } catch (cause) {
    console.error(
      "Embedding request failed.",
      cause instanceof Error ? cause.message : "",
    );
  }
  return results;
}
