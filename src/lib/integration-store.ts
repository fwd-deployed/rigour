import { eq, sql } from "drizzle-orm";
import {
  withActiveWorkspaceDb,
  resolveWorkspaceId,
  type WorkspaceDb,
} from "@/db/workspaces";
import { integrationConnections } from "@/db/schema";
import { decryptToken, encryptToken } from "./token-encryption";

export type ConnectionCredentials = {
  provider: string;
  externalAccountId: string;
  authType: "oauth" | "api_token";
  accessToken: string;
  refreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  scopes?: string[];
};

export function tokenContext(
  connection: { provider: string; externalAccountId: string },
  kind: "access" | "refresh",
) {
  return JSON.stringify([
    connection.provider,
    connection.externalAccountId,
    kind,
  ]);
}

export async function saveConnection({
  accessToken,
  refreshToken,
  ...fields
}: ConnectionCredentials) {
  return withActiveWorkspaceDb(async (db) => {
    const values = {
      ...fields,
      accessTokenEncrypted: encryptToken(
        accessToken,
        tokenContext(fields, "access"),
      ),
      // Undefined keeps the stored refresh token; OAuth refreshes often omit it.
      refreshTokenEncrypted:
        refreshToken &&
        encryptToken(refreshToken, tokenContext(fields, "refresh")),
    };
    const workspaceId = resolveWorkspaceId();
    const [record] = await db
      .insert(integrationConnections)
      .values({ ...values, workspaceId })
      .onConflictDoUpdate({
        target: [
          integrationConnections.provider,
          integrationConnections.externalAccountId,
        ],
        setWhere: eq(integrationConnections.workspaceId, workspaceId),
        set: {
          ...values,
          tokenExpiresAt: fields.tokenExpiresAt ?? null,
          updatedAt: new Date(),
        },
      })
      .returning({ id: integrationConnections.id });
    if (!record)
      throw new Error("Integration is already linked to another workspace.");
    return record.id;
  });
}

export async function getConnectionTokens(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .select()
      .from(integrationConnections)
      .where(eq(integrationConnections.id, id));
    if (!record) return undefined;
    return {
      accessToken: decryptToken(
        record.accessTokenEncrypted,
        tokenContext(record, "access"),
      ),
      refreshToken:
        record.refreshTokenEncrypted &&
        decryptToken(
          record.refreshTokenEncrypted,
          tokenContext(record, "refresh"),
        ),
      tokenExpiresAt: record.tokenExpiresAt,
    };
  });
}

export async function setSyncCursor(
  id: string,
  key: string,
  cursor: string,
  db?: Pick<WorkspaceDb, "update">,
) {
  return withActiveWorkspaceDb(async (scopedDb) => {
    const [record] = await (db ?? scopedDb)
      .update(integrationConnections)
      .set({
        syncCursors: sql`${integrationConnections.syncCursors} || jsonb_build_object(${key}::text, ${cursor}::text)`,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(integrationConnections.id, id))
      .returning({ syncCursors: integrationConnections.syncCursors });
    return record?.syncCursors;
  });
}
