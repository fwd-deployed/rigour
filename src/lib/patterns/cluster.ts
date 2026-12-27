import { words } from "../agent/records";
import { embedTexts } from "../ai/embeddings";

export type Clusterable = { id: string; title: string; text: string };

// Cosine similarity above which two asks are about the same thing. Scales
// differ by model; these suit each provider's default.
const thresholds: Record<string, number> = { ollama: 0.65, openai: 0.55 };
const wordThreshold = 0.45;
// Words that say what sort of request it is, not what it is about.
const common = words(
  "the and for with from our their needs need wants want support add allow cannot can not able please request",
);

type Similarity = (a: number, b: number) => number;

function cosine(a: number[], b: number[]) {
  let dot = 0;
  let left = 0;
  let right = 0;
  for (let index = 0; index < a.length; index++) {
    dot += a[index] * b[index];
    left += a[index] ** 2;
    right += b[index] ** 2;
  }
  return left && right ? dot / Math.sqrt(left * right) : 0;
}

// Shared title words. Deterministic, and needs no model.
export function titleSimilarity(titles: string[]): Similarity {
  const sets = titles.map(
    (title) => new Set([...words(title)].filter((word) => !common.has(word))),
  );
  return (a, b) => {
    const shared = [...sets[a]].filter((word) => sets[b].has(word)).length;
    return shared ? shared / Math.sqrt(sets[a].size * sets[b].size) : 0;
  };
}

/**
 * Groups by average similarity, so that a chain of near matches does not join
 * unrelated ends. Each group starts with its most typical member.
 */
export function group(
  count: number,
  similarity: Similarity,
  threshold: number,
) {
  const groups: number[][] = [];
  const average = (item: number, members: number[]) =>
    members.reduce(
      (sum, other) => sum + (other === item ? 0 : similarity(item, other)),
      0,
    ) /
    (members.length - (members.includes(item) ? 1 : 0));
  for (let item = 0; item < count; item++) {
    let best: number[] | undefined;
    let score = threshold;
    for (const members of groups) {
      const next = average(item, members);
      if (next >= score) [best, score] = [members, next];
    }
    if (best) best.push(item);
    else groups.push([item]);
  }
  return groups.map((members) => {
    if (members.length < 2) return members;
    const typical = members.reduce((a, b) =>
      average(b, members) > average(a, members) ? b : a,
    );
    return [typical, ...members.filter((item) => item !== typical)];
  });
}

/** Uses the configured embeddings, or title words when there are none. */
export async function cluster(items: Clusterable[]) {
  const { model, vectors } = await embedTexts(
    items.map((item) => `${item.title}\n${item.text}`),
  );
  const threshold = thresholds[model?.split(":")[0] ?? ""];
  const semantic =
    threshold !== undefined && vectors.every((vector) => vector !== null);
  const groups = group(
    items.length,
    semantic
      ? (a, b) => cosine(vectors[a]!, vectors[b]!)
      : titleSimilarity(items.map((item) => item.title)),
    semantic ? threshold : wordThreshold,
  );
  return {
    method: semantic ? model! : "title words",
    groups: groups.map((members) => members.map((index) => items[index].id)),
  };
}
