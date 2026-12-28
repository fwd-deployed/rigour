import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { withActiveWorkspaceDb, resolveWorkspaceId } from "@/db/workspaces";
import { accounts, callCloseouts, closeoutItems, useCases } from "@/db/schema";
import { parseActivityCreate } from "../activity-validation";
import { createActivity } from "../activity-store";
import { createAsk } from "../ask-store";
import type { AskFields } from "../asks";
import { indexCallSummary } from "../context-index/store";
import type { Extracted } from "./extract";
import { indexApprovedCloseouts } from "./settings";

export async function findCloseout(key: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [closeout] = await db
      .select()
      .from(callCloseouts)
      .where(
        and(
          eq(callCloseouts.workspaceId, resolveWorkspaceId()),
          eq(callCloseouts.key, key),
        ),
      );
    if (!closeout) return undefined;
    const items = await db
      .select({ id: closeoutItems.id })
      .from(closeoutItems)
      .where(eq(closeoutItems.closeoutId, closeout.id));
    return { id: closeout.id, items: items.length };
  });
}

/** Undefined when the account is archived or the use case isn't its own. */
export async function callScope(accountId: string, useCaseId: string | null) {
  return withActiveWorkspaceDb(async (db) => {
    const [account] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)));
    if (!account) return undefined;
    if (useCaseId) {
      const [useCase] = await db
        .select({ id: useCases.id })
        .from(useCases)
        .where(
          and(eq(useCases.id, useCaseId), eq(useCases.accountId, accountId)),
        );
      if (!useCase) return undefined;
    }
    return { accountId, useCaseId };
  });
}

export async function saveCloseout(
  call: {
    key: string;
    title: string;
    accountId: string;
    useCaseId: string | null;
    userId: string;
    endedAt: Date;
  },
  extracted: Extracted,
) {
  return withActiveWorkspaceDb(async (db) => {
    const { accountId, useCaseId } = call;
    const base = { accountId, useCaseId };
    const ask = { ...base, status: "Open" };
    const items = [
      {
        type: "call" as const,
        body: {
          ...base,
          kind: "Call",
          // The most an activity takes; a long call has many part summaries.
          summary: `${call.title}\n\n${extracted.summary}`.slice(0, 20_000),
          occurredAt: call.endedAt.toISOString(),
        },
      },
      ...extracted.asks.map((item) => ({
        type: "ask" as const,
        body: { ...ask, ...item, description: item.description || null },
      })),
      ...extracted.followUps.map((item) => ({
        type: "follow_up" as const,
        body: {
          ...base,
          kind: "Follow-up",
          summary: item.summary,
          dueAt: item.dueDate,
        },
      })),
      ...extracted.feedback.map((item) => ({
        type: "feedback" as const,
        body: {
          ...ask,
          title: item.title,
          description: item.description || null,
          kind: "Product Feedback",
          waitingOn: "Core Product",
          priority: "P2",
        },
      })),
    ];
    const saved = await db.transaction(async (tx) => {
      const workspaceId = resolveWorkspaceId();
      const [closeout] = await tx
        .insert(callCloseouts)
        .values({
          workspaceId,
          key: call.key,
          accountId,
          title: call.title,
          createdBy: call.userId,
        })
        .onConflictDoNothing()
        .returning({ id: callCloseouts.id });
      if (!closeout) return undefined;
      await tx.insert(closeoutItems).values(
        items.map((item, position) => ({
          ...item,
          workspaceId,
          position,
          closeoutId: closeout.id,
        })),
      );
      return { id: closeout.id, items: items.length };
    });
    // A concurrent retry saved it first.
    return saved ?? (await findCloseout(call.key))!;
  });
}

/** Closeouts with something left to review, newest first. */
export async function pendingCloseouts() {
  return withActiveWorkspaceDb(async (db) => {
    const waiting = db
      .select({ id: closeoutItems.closeoutId })
      .from(closeoutItems)
      .where(eq(closeoutItems.status, "pending"));
    const closeouts = await db
      .select({
        id: callCloseouts.id,
        title: callCloseouts.title,
        createdAt: callCloseouts.createdAt,
        accountId: accounts.id,
        accountName: accounts.name,
      })
      .from(callCloseouts)
      .innerJoin(accounts, eq(accounts.id, callCloseouts.accountId))
      .where(
        and(inArray(callCloseouts.id, waiting), isNull(accounts.archivedAt)),
      )
      .orderBy(desc(callCloseouts.createdAt))
      .limit(20);
    if (!closeouts.length) return [];
    const items = await db
      .select()
      .from(closeoutItems)
      .where(
        inArray(
          closeoutItems.closeoutId,
          closeouts.map(({ id }) => id),
        ),
      )
      .orderBy(asc(closeoutItems.position));
    return closeouts.map((closeout) => ({
      ...closeout,
      items: items.filter((item) => item.closeoutId === closeout.id),
    }));
  });
}

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const gone = new ReviewError("This account or use case no longer exists.", 409);

/** Writes the record and marks the item in one transaction, once. */
export function reviewItem(id: string, approve: boolean, userId: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(closeoutItems)
        .where(eq(closeoutItems.id, id))
        .for("update");
      if (!item) throw new ReviewError("This item was not found.", 404);
      if (item.status !== "pending")
        throw new ReviewError("This item was already reviewed.", 409);
      const status = approve ? ("approved" as const) : ("dismissed" as const);

      if (approve && (item.type === "call" || item.type === "follow_up")) {
        const activity = await createActivity(
          parseActivityCreate(item.body),
          userId,
          tx,
        );
        if (!activity) throw gone;
        if (item.type === "call" && (await indexApprovedCloseouts(tx)))
          await indexCallSummary(tx, activity);
      } else if (approve) {
        const ask = await createAsk(item.body as unknown as AskFields, tx);
        if (!ask) throw gone;
        // Asks have their own tab; this puts the approval on the timeline.
        await createActivity(
          {
            accountId: ask.accountId,
            useCaseId: ask.useCaseId,
            askId: ask.id,
            kind: "Note",
            summary: `${item.type === "feedback" ? "Product feedback" : "Ask"} added from a call: ${ask.title}`,
          },
          userId,
          tx,
        );
      }
      await tx
        .update(closeoutItems)
        .set({ status, updatedAt: new Date() })
        .where(eq(closeoutItems.id, id));
      return status;
    });
  });
}
