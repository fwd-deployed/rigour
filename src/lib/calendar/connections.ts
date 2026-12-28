import { and, eq, ne } from "drizzle-orm";
import { integrationConnections } from "@/db/schema";
import { resolveWorkspaceId, type WorkspaceDb } from "@/db/workspaces";
import {
  saveConnection,
  type ConnectionCredentials,
} from "../integration-store";
import { lockCalendarQueue, stopCalendarSyncs } from "../job-store";

export function calendarConnectionScope(workspaceId: string) {
  return and(
    eq(integrationConnections.workspaceId, workspaceId),
    eq(integrationConnections.provider, "google_calendar"),
  );
}

export async function calendarConnection(db: WorkspaceDb) {
  const [connection] = await db
    .select({ id: integrationConnections.id })
    .from(integrationConnections)
    .where(calendarConnectionScope(resolveWorkspaceId()))
    .limit(1);
  return connection;
}

export async function calendarSyncTarget(db: WorkspaceDb) {
  if (process.env.RIGOUR_USE_MOCKS === "true") return null;
  const connection = await calendarConnection(db);
  return (
    connection?.id ??
    (process.env.CALENDAR_SYNC_MODE === "live" ? undefined : null)
  );
}

export async function connectCalendar(
  db: WorkspaceDb,
  calendarId: string,
  token: Pick<
    ConnectionCredentials,
    "accessToken" | "refreshToken" | "scopes"
  > & { expiresAt: Date },
) {
  await lockCalendarQueue(db);
  const workspaceId = resolveWorkspaceId();
  const id = await saveConnection({
    provider: "google_calendar",
    // Google calendars can be shared with multiple Rigour workspaces.
    externalAccountId: JSON.stringify([workspaceId, calendarId]),
    authType: "oauth",
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    tokenExpiresAt: token.expiresAt,
    scopes: token.scopes,
  });
  await db
    .delete(integrationConnections)
    .where(
      and(
        calendarConnectionScope(workspaceId),
        ne(integrationConnections.id, id),
      ),
    );
  await stopCalendarSyncs(db);
  return id;
}

export async function disconnectCalendar(db: WorkspaceDb, id: string) {
  await lockCalendarQueue(db);
  const result = await db
    .delete(integrationConnections)
    .where(
      and(
        calendarConnectionScope(resolveWorkspaceId()),
        eq(integrationConnections.id, id),
      ),
    );
  if (result.rowCount) await stopCalendarSyncs(db);
  return result;
}
