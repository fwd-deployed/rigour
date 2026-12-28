import { redirect } from "next/navigation";
import { AiCard } from "@/components/integrations/ai-card";
import { ContextCard } from "@/components/context/context-card";
import { GitHubAppCard } from "@/components/integrations/github-app-card";
import { CalendarCard } from "@/components/integrations/calendar-card";
import { McpCard } from "@/components/integrations/mcp-card";
import { SlackPanel } from "@/components/integrations/slack-panel";
import { TrackerCard } from "@/components/integrations/tracker-card";
import { getAiSettings } from "@/lib/ai/settings";
import { contextIndexMode } from "@/lib/context-index/sources";
import { withWorkspaceDb } from "@/db/workspaces";
import { calendarSyncTarget } from "@/lib/calendar/connections";
import { calendarOAuthConfig } from "@/lib/calendar/google-oauth";
import { countCalendarEvents } from "@/lib/calendar/store";
import { listUseCaseAccounts } from "@/lib/use-case-store";
import { listSyncHealth } from "@/lib/job-store";
import { getExtensions } from "@/lib/extensions/registry";
import {
  githubApp,
  installationAccount,
  listInstallations,
} from "@/lib/github-app";
import { listLinearConnections } from "@/lib/linear-store";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { listApiTokens } from "@/lib/mcp/tokens";
import { hasTokenEncryptionConfig } from "@/lib/token-encryption";
import { slackPages } from "@/lib/slack-api";
import {
  getSlackConnection,
  listChannelMappings,
  listSlackConnections,
} from "@/lib/slack-store";
import { trackerMode } from "@/lib/trackers";
import { WorkspaceHeading } from "@/components/workspace-view";

type Channel = { id: string; name: string; is_ext_shared?: boolean };

async function availableChannels(connectionId: string) {
  try {
    const connection = await getSlackConnection({ id: connectionId });
    if (!connection) return null;
    return await slackPages(
      "users.conversations",
      connection.token,
      { types: "public_channel,private_channel", exclude_archived: "true" },
      (page) => page.channels as Channel[],
    );
  } catch {
    return null;
  }
}

export default async function Integrations({
  searchParams,
}: {
  searchParams: Promise<{
    slack?: string;
    linear?: string;
    calendar?: string;
    github?: string;
  }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const canManageSettings = hasWorkspaceRole(user.role, "admin");
  const [
    { slack, linear, calendar, github },
    connections,
    mappings,
    accounts,
    calendarId,
    ai,
    tokens,
    runs,
    linearConnections,
  ] = await Promise.all([
    searchParams,
    canManageSettings ? listSlackConnections() : [],
    canManageSettings ? listChannelMappings() : [],
    canManageSettings ? listUseCaseAccounts() : [],
    withWorkspaceDb(user.workspaceId, calendarSyncTarget),
    canManageSettings ? getAiSettings() : null,
    canManageSettings ? listApiTokens(user.id) : [],
    listSyncHealth(user.workspaceId),
    listLinearConnections(),
  ]);
  const calls =
    calendarId === undefined
      ? 0
      : await countCalendarEvents(user.workspaceId, calendarId);
  const { oauth } = getExtensions();
  const [slackApp, linearApp, calendarApp] = await Promise.all([
    oauth.getConfig("slack"),
    oauth.getConfig("linear"),
    calendarOAuthConfig(),
  ]);
  const githubConfig = await getExtensions().oauth.getConfig("github");
  const app = await githubApp();
  const installations = canManageSettings
    ? await Promise.all(
        (await listInstallations()).map(async (item) => ({
          ...item,
          account: app && (await installationAccount(app, item.installationId)),
        })),
      )
    : [];
  const health = new Map(runs.map((run) => [run.integrationKey, run]));
  const workspaces = await Promise.all(
    connections.map(async ({ id, teamId, syncCursors }) => {
      const channels = await availableChannels(id);
      const mapped = mappings.filter((row) => row.connectionId === id);
      return {
        id,
        teamId,
        channels:
          channels &&
          channels
            .filter(
              (channel) => !mapped.some((row) => row.channelId === channel.id),
            )
            .map((channel) => ({
              id: channel.id,
              name: channel.name,
              shared: Boolean(channel.is_ext_shared),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        mappings: mapped.map((row) => ({
          id: row.id,
          name: row.name,
          accountId: row.accountId,
          accountName: row.accountName,
          archived: Boolean(row.accountArchivedAt),
          health: health.get(`slack:${row.id}`),
          syncedThrough: syncCursors[row.channelId]
            ? new Date(Number(syncCursors[row.channelId]) * 1000)
                .toISOString()
                .slice(0, 10)
            : null,
        })),
      };
    }),
  );

  return (
    <>
      <WorkspaceHeading
        title="Integrations"
        description="Bring customer conversations, meetings, and tracker status into their accounts."
      />
      {slack && (
        <p role="status" className="mt-4 text-sm">
          {slack === "connected"
            ? "Slack connected."
            : "Slack could not be connected. Try again."}
        </p>
      )}
      {(linear === "connected" || linear === "error") && (
        <p role="status" className="mt-4 text-sm">
          {linear === "connected"
            ? "Linear connected."
            : "Linear could not be connected. Try again."}
        </p>
      )}
      {github && (
        <p role="status" className="mt-4 text-sm">
          {github === "connected"
            ? "GitHub App connected."
            : "GitHub App could not be connected. Try again."}
        </p>
      )}
      <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        {canManageSettings && ai ? (
          <>
            <SlackPanel
              workspaces={workspaces}
              accounts={accounts}
              oauth={Boolean(slackApp?.clientId && slackApp.clientSecret)}
              missing={[
                !hasTokenEncryptionConfig() && "INTEGRATION_ENCRYPTION_KEYS",
                !slackApp?.signingSecret && "SLACK_SIGNING_SECRET",
              ].filter((name) => name !== false)}
            />
            <GitHubAppCard
              installations={installations}
              installable={Boolean(
                app?.appSlug && app.clientId && app.clientSecret,
              )}
            />
            <AiCard settings={ai} />
            <McpCard tokens={tokens} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            AI, Slack, and MCP settings are read-only for your role. Ask an
            admin or owner to make changes.
          </p>
        )}
        <ContextCard
          canEdit={canEdit}
          mode={contextIndexMode()}
          minutes={Number(process.env.CONTEXT_INDEX_INTERVAL_MINUTES) || 0}
          health={health.get("context_index")}
        />
        <CalendarCard
          canEdit={canEdit && calendarId !== undefined}
          connectionId={calendarId}
          canManage={canManageSettings}
          oauth={Boolean(
            calendarApp &&
            hasTokenEncryptionConfig() &&
            process.env.RIGOUR_USE_MOCKS !== "true",
          )}
          oauthResult={calendar}
          matched={calls}
          health={health.get("calendar_sync")}
        />
        <TrackerCard
          mode={trackerMode()}
          trackers={[
            {
              name: "Linear",
              path: "/api/linear/webhook",
              configured: Boolean(linearApp?.signingSecret),
            },
            {
              name: "GitHub",
              path: "/api/github/webhook",
              configured: Boolean(githubConfig?.signingSecret),
            },
          ]}
          linearConnections={linearConnections.map(
            ({ id, organizationId }) => ({ id, organizationId }),
          )}
          canManageLinear={canManageSettings}
          linearOAuth={Boolean(linearApp?.clientId && linearApp.clientSecret)}
        />
      </div>
    </>
  );
}
