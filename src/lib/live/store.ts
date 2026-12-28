import { and, desc, eq, isNull, notInArray } from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  activities,
  asks,
  contextChunks,
  deployments,
  useCases,
} from "@/db/schema";
import type { Graph } from "./detect";

const recent = 200;

/** Undefined when the account is archived or the use case isn't its own. */
export async function loadGraph(
  accountId: string,
  useCaseId: string | null,
): Promise<Graph | undefined> {
  return withActiveWorkspaceDb(async (db) => {
    const [account] = await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)));
    if (!account) return undefined;
    const projects = await db
      .select()
      .from(useCases)
      .where(eq(useCases.accountId, accountId));
    const useCase = projects.find((item) => item.id === useCaseId);
    if (useCaseId && !useCase) return undefined;

    const [hosted, openAsks, decided, messages] = await Promise.all([
      db.select().from(deployments).where(eq(deployments.accountId, accountId)),
      db
        .select()
        .from(asks)
        .where(
          and(
            eq(asks.accountId, accountId),
            notInArray(asks.status, ["Done", "Won't Do"]),
          ),
        )
        .orderBy(desc(asks.createdAt))
        .limit(recent),
      db
        .select()
        .from(activities)
        .where(
          and(
            eq(activities.accountId, accountId),
            eq(activities.kind, "Slack Decision"),
          ),
        )
        .orderBy(desc(activities.occurredAt))
        .limit(recent),
      db
        .select()
        .from(contextChunks)
        .where(
          and(
            eq(contextChunks.accountId, accountId),
            eq(contextChunks.source, "slack"),
          ),
        )
        .orderBy(desc(contextChunks.createdAt))
        .limit(recent),
    ]);
    // Another project's records would answer for the wrong scope.
    const relevant = (item: { useCaseId: string | null }) =>
      !useCase || !item.useCaseId || item.useCaseId === useCase.id;

    return {
      account,
      useCases: useCase ? [useCase] : projects,
      useCaseId: useCase?.id ?? null,
      // Customers ask about any of their environments; the call's comes first.
      deployments: hosted.toSorted(
        (a, b) =>
          Number(b.id === useCase?.deploymentId) -
          Number(a.id === useCase?.deploymentId),
      ),
      asks: openAsks.filter(relevant),
      decisions: [
        ...decided.filter(relevant).map((item) => ({
          id: item.id,
          text: item.summary,
        })),
        // Only messages that record a decision, not all channel talk.
        ...messages
          .filter(relevant)
          .filter((item) => /\b(decid|decision|agreed)/i.test(item.content))
          .map((item) => ({
            id: item.id,
            text: item.content,
          })),
      ],
    };
  });
}
