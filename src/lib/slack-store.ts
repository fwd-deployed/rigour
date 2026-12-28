import { and, asc, eq, isNull, like, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { type WorkspaceDb, withActiveWorkspaceDb } from "@/db/workspaces";
import {
  accounts,
  contextChunks,
  integrationConnections,
  slackCaptures,
  slackChannels,
} from "@/db/schema";
import { setSyncCursor } from "./integration-store";
import { getValidAccessToken } from "./token-refresh";

export async function findSlackWorkspace(teamId: string) {
  if ((process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") === "self_hosted")
    return withActiveWorkspaceDb((db) => lookupSlackWorkspace(db, teamId));
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return lookupSlackWorkspace(db, teamId);
}

async function lookupSlackWorkspace(
  db: Pick<WorkspaceDb, "select">,
  teamId: string,
) {
  const [connection] = await db
    .select({ workspaceId: integrationConnections.workspaceId })
    .from(integrationConnections)
    .where(
      and(
        eq(integrationConnections.provider, "slack"),
        eq(integrationConnections.externalAccountId, teamId),
      ),
    );
  return connection?.workspaceId;
}

export function listSlackConnections() {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select({
        id: integrationConnections.id,
        teamId: integrationConnections.externalAccountId,
        syncCursors: integrationConnections.syncCursors,
      })
      .from(integrationConnections)
      .where(eq(integrationConnections.provider, "slack"))
      .orderBy(asc(integrationConnections.createdAt));
  });
}

type ConnectionKey = { id: string } | { teamId: string };

export function findSlackConnection(by: ConnectionKey) {
  return withActiveWorkspaceDb(async (db) => {
    const [connection] = await db
      .select({
        id: integrationConnections.id,
        teamId: integrationConnections.externalAccountId,
        syncCursors: integrationConnections.syncCursors,
        workspaceId: integrationConnections.workspaceId,
      })
      .from(integrationConnections)
      .where(
        and(
          eq(integrationConnections.provider, "slack"),
          "id" in by
            ? eq(integrationConnections.id, by.id)
            : eq(integrationConnections.externalAccountId, by.teamId),
        ),
      );
    return connection;
  });
}

export async function getSlackConnection(by: ConnectionKey) {
  const found = await findSlackConnection(by);
  if (!found) return undefined;
  const { workspaceId, ...connection } = found;
  const token = await getValidAccessToken(workspaceId, connection.id);
  return token ? { ...connection, token } : undefined;
}

export async function deleteSlackConnection(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    const [record] = await db
      .delete(integrationConnections)
      .where(
        and(
          eq(integrationConnections.id, id),
          eq(integrationConnections.provider, "slack"),
        ),
      )
      .returning({ id: integrationConnections.id });
    return Boolean(record);
  });
}

const channelSelection = {
  id: slackChannels.id,
  connectionId: slackChannels.connectionId,
  channelId: slackChannels.channelId,
  name: slackChannels.name,
  accountId: slackChannels.accountId,
  accountName: accounts.name,
  accountArchivedAt: accounts.archivedAt,
};

// Includes archived accounts so their mappings can still be removed.
export function listChannelMappings() {
  return withActiveWorkspaceDb(async (db) => {
    return db
      .select(channelSelection)
      .from(slackChannels)
      .innerJoin(accounts, eq(slackChannels.accountId, accounts.id))
      .orderBy(asc(slackChannels.name), asc(slackChannels.id));
  });
}

// Mappings to archived accounts are inactive: nothing is ingested or captured.
export async function findChannelMapping(
  by: { id: string } | { connectionId: string; channelId: string },
) {
  return withActiveWorkspaceDb(async (db) => {
    const [mapping] = await db
      .select(channelSelection)
      .from(slackChannels)
      .innerJoin(accounts, eq(slackChannels.accountId, accounts.id))
      .where(
        and(
          isNull(accounts.archivedAt),
          "id" in by
            ? eq(slackChannels.id, by.id)
            : and(
                eq(slackChannels.connectionId, by.connectionId),
                eq(slackChannels.channelId, by.channelId),
              ),
        ),
      );
    return mapping;
  });
}

export type ChannelMapping = NonNullable<
  Awaited<ReturnType<typeof findChannelMapping>>
>;

// Slack can give a private channel a new ID when it is shared externally.
export function renameChannel(connectionId: string, from: string, to: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      const [mapping] = await tx
        .update(slackChannels)
        .set({ channelId: to, updatedAt: new Date() })
        .where(
          and(
            eq(slackChannels.connectionId, connectionId),
            eq(slackChannels.channelId, from),
          ),
        )
        .returning({ id: slackChannels.id });
      if (!mapping) return;
      await tx
        .update(contextChunks)
        .set({
          sourceId: sql`${to}::text || substr(${contextChunks.sourceId}, ${from.length + 1}::int)`,
        })
        .where(
          and(
            eq(contextChunks.connectionId, connectionId),
            eq(contextChunks.source, "slack"),
            like(contextChunks.sourceId, `${from}:%`),
          ),
        );
      await tx
        .update(slackCaptures)
        .set({ channelId: to })
        .where(
          and(
            eq(slackCaptures.connectionId, connectionId),
            eq(slackCaptures.channelId, from),
          ),
        );
      const cursors = integrationConnections.syncCursors;
      await tx
        .update(integrationConnections)
        .set({
          syncCursors: sql`(${cursors} - ${from}::text) || jsonb_build_object(${to}::text, ${cursors} -> ${from}::text)`,
        })
        .where(
          and(
            eq(integrationConnections.id, connectionId),
            sql`jsonb_exists(${cursors}, ${from})`,
          ),
        );
    });
  });
}

// The share lock makes a concurrent removal wait, then clear this cursor. A
// channel ID changed during the sync gets no cursor, so the next sync reruns.
export function saveChannelCursor(
  mappingId: string,
  channelId: string,
  cursor: string,
) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      const [mapping] = await tx
        .select()
        .from(slackChannels)
        .where(
          and(
            eq(slackChannels.id, mappingId),
            eq(slackChannels.channelId, channelId),
          ),
        )
        .for("share");
      if (mapping)
        await setSyncCursor(
          mapping.connectionId,
          mapping.channelId,
          cursor,
          tx,
        );
    });
  });
}

export function createChannelMapping(values: {
  connectionId: string;
  channelId: string;
  name: string;
  accountId: string;
}) {
  return withActiveWorkspaceDb(async (db) => {
    type Result = { id: string } | "account_not_found" | "already_mapped";
    return db.transaction(async (tx): Promise<Result> => {
      const [account] = await tx
        .select({ workspaceId: accounts.workspaceId })
        .from(accounts)
        .where(
          and(eq(accounts.id, values.accountId), isNull(accounts.archivedAt)),
        )
        .for("share");
      if (!account) return "account_not_found";
      const [mapping] = await tx
        .insert(slackChannels)
        .values({ ...values, workspaceId: account.workspaceId })
        .onConflictDoNothing()
        .returning({ id: slackChannels.id });
      return mapping ?? "already_mapped";
    });
  });
}

// Removing a mapping also removes what was ingested through it, so a channel
// mapped to the wrong customer leaves no content behind on that account.
export function deleteChannelMapping(id: string) {
  return withActiveWorkspaceDb(async (db) => {
    return db.transaction(async (tx) => {
      const [mapping] = await tx
        .delete(slackChannels)
        .where(eq(slackChannels.id, id))
        .returning();
      if (!mapping) return false;
      await tx
        .delete(contextChunks)
        .where(
          and(
            eq(contextChunks.connectionId, mapping.connectionId),
            eq(contextChunks.source, "slack"),
            like(contextChunks.sourceId, `${mapping.channelId}:%`),
          ),
        );
      await tx
        .update(integrationConnections)
        .set({
          syncCursors: sql`${integrationConnections.syncCursors} - ${mapping.channelId}::text`,
        })
        .where(eq(integrationConnections.id, mapping.connectionId));
      return true;
    });
  });
}
