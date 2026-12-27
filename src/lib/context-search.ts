import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { accounts, contextChunks } from "@/db/schema";

const candidates = 50;
// Reciprocal rank fusion damping constant.
const rankConstant = 60;

export type ContextSearch = {
  /** Omit to search every account. */
  accountId?: string;
  useCaseId?: string;
  query: string;
  /** Without one, only keyword matches are returned. */
  embedding?: number[] | null;
  /** Limits semantic matches to vectors from this model. */
  embeddingModel?: string;
  /** Drops semantic matches less similar than this (cosine). */
  minSimilarity?: number;
  /** Match keywords if any word appears, not only all of them. */
  anyTerm?: boolean;
  limit?: number;
};

export async function searchContext({
  accountId,
  useCaseId,
  query,
  embedding,
  embeddingModel,
  minSimilarity,
  anyTerm,
  limit = 10,
}: ContextSearch) {
  const db = getDb();
  if (!db) throw new Error("Database unavailable");

  const scope = and(
    accountId ? eq(contextChunks.accountId, accountId) : undefined,
    useCaseId ? eq(contextChunks.useCaseId, useCaseId) : undefined,
    inArray(
      contextChunks.accountId,
      db
        .select({ id: accounts.id })
        .from(accounts)
        .where(isNull(accounts.archivedAt)),
    ),
  );
  const tsquery = anyTerm
    ? sql`replace(plainto_tsquery('english', ${query})::text, '&', '|')::tsquery`
    : sql`websearch_to_tsquery('english', ${query})`;
  const relevance = sql`ts_rank_cd(${contextChunks.searchVector}, ${tsquery})`;
  const rankedBy = (order: ReturnType<typeof sql>) => ({
    id: contextChunks.id,
    rank: sql<number>`row_number() over (order by ${order}, ${contextChunks.id})`.as(
      "rank",
    ),
  });

  const keyword = db
    .select(rankedBy(sql`${relevance} desc`))
    .from(contextChunks)
    .where(and(scope, sql`${contextChunks.searchVector} @@ ${tsquery}`))
    .orderBy(desc(relevance), asc(contextChunks.id))
    .limit(candidates);
  let ranked = keyword.$dynamic();
  if (embedding) {
    const distance = cosineDistance(contextChunks.embedding, embedding);
    const semantic = db
      .select(rankedBy(distance))
      .from(contextChunks)
      .where(
        and(
          scope,
          isNotNull(contextChunks.embedding),
          embeddingModel
            ? eq(contextChunks.embeddingModel, embeddingModel)
            : undefined,
          minSimilarity === undefined
            ? undefined
            : lte(distance, 1 - minSimilarity),
        ),
      )
      .orderBy(distance, asc(contextChunks.id))
      .limit(candidates);
    ranked = unionAll(semantic, keyword) as unknown as typeof ranked;
  }
  const matches = ranked.as("matches");

  const score =
    sql<number>`sum(1.0 / (${rankConstant}::int + ${matches.rank}))`.mapWith(
      Number,
    );
  return db
    .select({
      id: contextChunks.id,
      accountId: contextChunks.accountId,
      useCaseId: contextChunks.useCaseId,
      connectionId: contextChunks.connectionId,
      source: contextChunks.source,
      sourceId: contextChunks.sourceId,
      sourceUrl: contextChunks.sourceUrl,
      chunkIndex: contextChunks.chunkIndex,
      content: contextChunks.content,
      score,
    })
    .from(matches)
    .innerJoin(contextChunks, eq(contextChunks.id, matches.id))
    .groupBy(contextChunks.id)
    .orderBy(desc(score), asc(contextChunks.id))
    .limit(limit);
}
