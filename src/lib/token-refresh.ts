import { setTimeout as sleep } from "node:timers/promises";
import { and, eq, sql } from "drizzle-orm";
import { integrationConnections } from "@/db/schema";
import {
  runDetached,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import { getExtensions } from "./extensions/registry";
import {
  calendarOAuthConfig,
  requestCalendarToken,
} from "./calendar/google-oauth";
import { tokenContext } from "./integration-store";
import { exchangeLinearToken } from "./linear-api";
import { slackApi } from "./slack-api";
import { decryptToken, encryptToken } from "./token-encryption";

const refreshMarginMs = 5 * 60_000;
const lockWaitMs = 30_000;
const lockPollMs = 100;

type Refreshed = {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
};

async function refreshSlackToken(refreshToken: string): Promise<Refreshed> {
  const app = await getExtensions().oauth.getConfig("slack");
  if (!app?.clientId || !app.clientSecret)
    throw new Error("Slack OAuth is not configured.");
  const result = await slackApi<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  }>("oauth.v2.access", null, {
    client_id: app.clientId,
    client_secret: app.clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  if (!result.access_token || !result.refresh_token || !result.expires_in)
    throw new Error("Slack returned an incomplete token refresh.");
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt: new Date(Date.now() + result.expires_in * 1000),
  };
}

async function refreshLinearToken(refreshToken: string): Promise<Refreshed> {
  const app = await getExtensions().oauth.getConfig("linear");
  if (!app?.clientId || !app.clientSecret)
    throw new Error("Linear OAuth is not configured.");
  const result = await exchangeLinearToken({
    client_id: app.clientId,
    client_secret: app.clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  if (!result.expires_in)
    throw new Error("Linear returned an incomplete token refresh.");
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token ?? refreshToken,
    expiresAt: new Date(Date.now() + result.expires_in * 1000),
  };
}

async function refreshCalendarToken(refreshToken: string): Promise<Refreshed> {
  const app = await calendarOAuthConfig();
  if (!app) throw new Error("Google Calendar OAuth is not configured.");
  const next = await requestCalendarToken(app, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  return { ...next, refreshToken: next.refreshToken ?? refreshToken };
}

const refreshers: Record<string, (refreshToken: string) => Promise<Refreshed>> =
  {
    slack: refreshSlackToken,
    linear: refreshLinearToken,
    google_calendar: refreshCalendarToken,
  };

type Connection = typeof integrationConnections.$inferSelect;

async function findConnection(db: WorkspaceDb, id: string) {
  const [connection] = await db
    .select()
    .from(integrationConnections)
    .where(eq(integrationConnections.id, id));
  return connection;
}

function isFresh({ tokenExpiresAt }: Connection) {
  return (
    !tokenExpiresAt || tokenExpiresAt.getTime() > Date.now() + refreshMarginMs
  );
}

function accessToken(connection: Connection) {
  return decryptToken(
    connection.accessTokenEncrypted,
    tokenContext(connection, "access"),
  );
}

export async function tryLockTokenRefresh(db: WorkspaceDb, id: string) {
  const {
    rows: [lock],
  } = await db.execute<{ locked: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`token-refresh:${id}`}, 0)) AS locked`,
  );
  return lock.locked;
}

// Null when another process holds the lock.
async function refreshLocked(db: WorkspaceDb, id: string) {
  if (!(await tryLockTokenRefresh(db, id))) return null;
  const connection = await findConnection(db, id);
  if (!connection) return { token: undefined };
  if (isFresh(connection)) return { token: accessToken(connection) };

  const refresh = refreshers[connection.provider];
  const stored = connection.refreshTokenEncrypted;
  if (!refresh || !stored) {
    if (connection.tokenExpiresAt!.getTime() > Date.now())
      return { token: accessToken(connection) };
    throw new Error("The access token expired. Reconnect the integration.");
  }
  const next = await refresh(
    decryptToken(stored, tokenContext(connection, "refresh")),
  );
  const [saved] = await db
    .update(integrationConnections)
    .set({
      accessTokenEncrypted: encryptToken(
        next.accessToken,
        tokenContext(connection, "access"),
      ),
      refreshTokenEncrypted: encryptToken(
        next.refreshToken,
        tokenContext(connection, "refresh"),
      ),
      tokenExpiresAt: next.expiresAt,
      updatedAt: new Date(),
    })
    // A reinstall during the refresh stores newer tokens; keep those.
    .where(
      and(
        eq(integrationConnections.id, id),
        eq(integrationConnections.refreshTokenEncrypted, stored),
      ),
    )
    .returning({ id: integrationConnections.id });
  if (saved) return { token: next.accessToken };
  const current = await findConnection(db, id);
  return { token: current && accessToken(current) };
}

/**
 * The connection's access token, refreshed first if it is about to expire.
 * Undefined when the workspace has no such connection.
 */
export async function getValidAccessToken(
  workspaceId: string,
  connectionId: string,
): Promise<string | undefined> {
  const connection = await withWorkspaceDb(workspaceId, (db) =>
    findConnection(db, connectionId),
  );
  if (!connection) return undefined;
  if (isFresh(connection)) return accessToken(connection);

  const deadline = Date.now() + lockWaitMs;
  for (;;) {
    // Providers rotate the refresh token, so it commits apart from the
    // caller's transaction, which may still roll back.
    const result = await runDetached(() =>
      withWorkspaceDb(workspaceId, (db) => refreshLocked(db, connectionId)),
    );
    if (result) return result.token;
    if (Date.now() > deadline)
      throw new Error("Timed out waiting for a token refresh.");
    await sleep(lockPollMs);
  }
}
