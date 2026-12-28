import { and, eq, isNull } from "drizzle-orm";
import { getDb, getSystemDb } from "@/db";
import { aiSettings, integrationConnections, workspaces } from "@/db/schema";
import { withWorkspaceDb } from "@/db/workspaces";
import { decryptAiKey } from "./ai/config";
import { tokenContext } from "./integration-store";
import { tryLockTokenRefresh } from "./token-refresh";
import {
  encryptToken,
  getActiveTokenKeyId,
  getTokenKeyId,
  reencryptToken,
} from "./token-encryption";

export async function rotateKeys({ dryRun = false } = {}) {
  const activeId = getActiveTokenKeyId();
  if (!activeId)
    throw new Error("Configure INTEGRATION_ENCRYPTION_KEYS before rotating");
  const system = getSystemDb();
  if (!system || !getDb()) throw new Error("Database unavailable");
  const scopes = await system.select({ id: workspaces.id }).from(workspaces);
  const result = {
    activeKeyId: activeId,
    dryRun,
    pending: 0,
    rotated: 0,
    conflicts: 0,
  };
  for (const { id: workspaceId } of scopes) {
    await withWorkspaceDb(workspaceId, async (db) => {
      const pending = (value: string | null): value is string =>
        value !== null && getTokenKeyId(value) !== activeId;
      const commit = async (
        update: () => Promise<{ rowCount: number | null }>,
      ) => {
        result.pending++;
        if (dryRun) return;
        if ((await update()).rowCount) result.rotated++;
        else result.conflicts++;
      };

      const connections = await db
        .select({
          id: integrationConnections.id,
          provider: integrationConnections.provider,
          externalAccountId: integrationConnections.externalAccountId,
          access: integrationConnections.accessTokenEncrypted,
          refresh: integrationConnections.refreshTokenEncrypted,
        })
        .from(integrationConnections);
      for (const row of connections) {
        if (!pending(row.access) && !pending(row.refresh)) continue;
        if (!dryRun && !(await tryLockTokenRefresh(db, row.id))) {
          result.pending++;
          result.conflicts++;
          continue;
        }
        const access = pending(row.access)
          ? reencryptToken(row.access, tokenContext(row, "access"))
          : undefined;
        const refresh = pending(row.refresh)
          ? reencryptToken(row.refresh, tokenContext(row, "refresh"))
          : undefined;
        if (access === undefined && refresh === undefined) continue;
        await commit(() =>
          db
            .update(integrationConnections)
            .set({
              accessTokenEncrypted: access,
              refreshTokenEncrypted: refresh,
            })
            .where(
              and(
                eq(integrationConnections.id, row.id),
                eq(integrationConnections.accessTokenEncrypted, row.access),
                row.refresh === null
                  ? isNull(integrationConnections.refreshTokenEncrypted)
                  : eq(
                      integrationConnections.refreshTokenEncrypted,
                      row.refresh,
                    ),
              ),
            ),
        );
      }

      const [saved] = await db
        .select({
          anthropic: aiSettings.anthropicKey,
          openai: aiSettings.openaiKey,
        })
        .from(aiSettings);
      if (!saved) return;
      for (const name of ["anthropic", "openai"] as const) {
        const stored = saved[name];
        if (!pending(stored)) continue;
        const value = encryptToken(
          decryptAiKey(stored, workspaceId, name),
          `ai:${workspaceId}:${name}`,
        );
        const field = name === "anthropic" ? "anthropicKey" : "openaiKey";
        await commit(() =>
          db
            .update(aiSettings)
            .set({ [field]: value })
            .where(
              and(
                eq(aiSettings.workspaceId, workspaceId),
                eq(aiSettings[field], stored),
              ),
            ),
        );
      }
    });
  }
  return result;
}
