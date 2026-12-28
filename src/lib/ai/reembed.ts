import { and, eq, isNull, sql } from "drizzle-orm";
import { accounts, contextChunks } from "@/db/schema";
import { runDetached, withWorkspaceDb } from "@/db/workspaces";
import { getExtensions } from "../extensions/registry";
import { aiConfig } from "./config";
import { embeddingIdentity, embedTexts } from "./embeddings";

export type ReembedJobStatus = {
  status: "idle" | "running" | "completed" | "failed";
  targetModel: string | null;
  total: number;
  updated: number;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
};

type ReembedState = {
  statuses: Map<string, ReembedJobStatus>;
  running: Map<string, Promise<ReembedJobStatus>>;
  rerun: Set<string>;
};

const stateKey = Symbol.for("rigour.ai.reembed");
const globalStore = globalThis as { [stateKey]?: ReembedState };

function state(): ReembedState {
  if (!globalStore[stateKey]) {
    globalStore[stateKey] = {
      statuses: new Map(),
      running: new Map(),
      rerun: new Set(),
    };
  }
  return globalStore[stateKey];
}

export function getReembedStatus(workspaceId: string): ReembedJobStatus | null {
  return state().statuses.get(workspaceId) ?? null;
}

export function resetReembedJobs() {
  const current = state();
  current.statuses.clear();
  current.running.clear();
  current.rerun.clear();
}

const batchSize = 100;

/** Re-embeds all chunks in one workspace whose embedding model differs from active config. */
export async function reembedWorkspace(
  workspaceId: string,
): Promise<ReembedJobStatus> {
  const store = state();
  const startedAt = new Date().toISOString();
  const status: ReembedJobStatus = {
    status: "running",
    targetModel: null,
    total: 0,
    updated: 0,
    startedAt,
  };
  store.statuses.set(workspaceId, { ...status });

  try {
    const config = await withWorkspaceDb(workspaceId, aiConfig);
    const resolved = await getExtensions().ai.resolveConfig(
      workspaceId,
      config,
    );
    const targetModel = embeddingIdentity(resolved);
    status.targetModel = targetModel;
    if (!targetModel) {
      status.status = "completed";
      status.finishedAt = new Date().toISOString();
      store.statuses.set(workspaceId, { ...status });
      return { ...status };
    }

    const stale = await withWorkspaceDb(workspaceId, (db) =>
      db
        .select({ id: contextChunks.id, content: contextChunks.content })
        .from(contextChunks)
        .innerJoin(accounts, eq(accounts.id, contextChunks.accountId))
        .where(
          and(
            isNull(accounts.archivedAt),
            sql`${contextChunks.embeddingModel} is distinct from ${targetModel}`,
          ),
        ),
    );

    status.total = stale.length;
    store.statuses.set(workspaceId, { ...status });

    for (let start = 0; start < stale.length; start += batchSize) {
      const slice = stale.slice(start, start + batchSize);
      const embedded = await embedTexts(
        slice.map((row) => row.content),
        () => withWorkspaceDb(workspaceId, aiConfig),
      );
      if (!embedded.model) break;
      await withWorkspaceDb(workspaceId, async (db) => {
        for (const [index, { id }] of slice.entries()) {
          const embedding = embedded.vectors[index];
          if (!embedding) continue;
          await db
            .update(contextChunks)
            .set({ embedding, embeddingModel: embedded.model })
            .where(eq(contextChunks.id, id));
          status.updated += 1;
        }
      });
      store.statuses.set(workspaceId, { ...status });
    }

    status.status = "completed";
    status.finishedAt = new Date().toISOString();
    store.statuses.set(workspaceId, { ...status });
    return { ...status };
  } catch (cause) {
    status.status = "failed";
    status.error = cause instanceof Error ? cause.message : "Re-embed failed.";
    status.finishedAt = new Date().toISOString();
    store.statuses.set(workspaceId, { ...status });
    return { ...status };
  }
}

export function enqueueWorkspaceReembed(
  workspaceId: string,
  defer?: (task: () => void | Promise<void>) => void,
) {
  const store = state();
  const run = async (): Promise<ReembedJobStatus> => {
    const existing = store.running.get(workspaceId);
    if (existing) {
      store.rerun.add(workspaceId);
      return existing;
    }
    const promise = (async () => {
      try {
        let last = await reembedWorkspace(workspaceId);
        while (store.rerun.delete(workspaceId)) {
          last = await reembedWorkspace(workspaceId);
        }
        return last;
      } finally {
        store.running.delete(workspaceId);
      }
    })();
    store.running.set(workspaceId, promise);
    return promise;
  };

  if (defer) {
    try {
      defer(async () => {
        await runDetached(run);
      });
      return;
    } catch {
      // Outside a Next.js request scope (e.g. unit tests); run asynchronously.
    }
  }
  runDetached(() => {
    void run();
  });
}
