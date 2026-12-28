import { redirect } from "next/navigation";
import { AiCard } from "@/components/integrations/ai-card";
import { ContextCard } from "@/components/context/context-card";
import { CalendarCard } from "@/components/integrations/calendar-card";
import { McpCard } from "@/components/integrations/mcp-card";
import { SlackPanel } from "@/components/integrations/slack-panel";
import { TrackerCard } from "@/components/integrations/tracker-card";
import { getAiSettings } from "@/lib/ai/settings";
import { contextIndexMode } from "@/lib/context-index/sources";
import { calendarMode } from "@/lib/calendar";
import { countCalendarEvents } from "@/lib/calendar/store";
import { listUseCaseAccounts } from "@/lib/use-case-store";
import { listSyncHealth } from "@/lib/job-store";
import { getExtensions } from "@/lib/extensions/registry";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { listApiTokens } from "@/lib/mcp/tokens";
import { slackPages } from "@/lib/slack-api";
import {
  getSlackConnection,
  listChannelMappings,
  listSlackConnections,
} from "@/lib/slack-store";
import { trackerMode, trackerWebhookSecrets } from "@/lib/trackers";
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
  searchParams: Promise<{ slack?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const canManageSettings = hasWorkspaceRole(user.role, "admin");
  const [{ slack }, connections, mappings, accounts, calls, ai, tokens, runs] =
    await Promise.all([
      searchParams,
      canManageSettings ? listSlackConnections() : [],
      canManageSettings ? listChannelMappings() : [],
      canManageSettings ? listUseCaseAccounts() : [],
      countCalendarEvents(),
      canManageSettings ? getAiSettings() : null,
      canManageSettings ? listApiTokens(user.id) : [],
      listSyncHealth(user.workspaceId),
    ]);
  const slackApp = await getExtensions().oauth.getConfig("slack");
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
      <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        {canManageSettings && ai ? (
          <>
            <SlackPanel
              workspaces={workspaces}
              accounts={accounts}
              oauth={Boolean(slackApp?.clientId && slackApp.clientSecret)}
              missing={[
                !process.env.INTEGRATION_ENCRYPTION_KEY &&
                  "INTEGRATION_ENCRYPTION_KEY",
                !slackApp?.signingSecret && "SLACK_SIGNING_SECRET",
              ].filter((name) => name !== false)}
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
          canEdit={canEdit}
          mode={calendarMode()}
          matched={calls}
          health={health.get("calendar_sync")}
        />
        <TrackerCard
          mode={trackerMode()}
          trackers={(
            [
              ["Linear", "linear"],
              ["GitHub", "github"],
            ] as const
          ).map(([name, provider]) => ({
            name,
            path: `/api/${provider}/webhook`,
            configured: Boolean(process.env[trackerWebhookSecrets[provider]]),
          }))}
        />
      </div>
    </>
  );
}
