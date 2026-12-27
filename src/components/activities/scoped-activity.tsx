import { Layers } from "lucide-react";
import type { DetailSearch } from "@/components/detail-tabs";
import { FilterToolbar } from "@/components/filter-toolbar";
import { activityKinds, type ActivityFilters } from "@/lib/activities";
import { listActivities } from "@/lib/activity-store";
import { listAsks } from "@/lib/ask-store";
import { listDeployments } from "@/lib/deployment-store";
import { toSearchParams } from "@/lib/filter-query";
import { ActivityPanel } from "./activity-panel";

async function loadActivity(
  accountId: string,
  deploymentId: string | undefined,
  kind: ActivityFilters["kind"],
) {
  const scope = { accountId, deploymentId };
  const [timeline, followups, asks, deployments] = await Promise.all([
    listActivities({ ...scope, kind }),
    listActivities({ ...scope, openFollowups: true }),
    listAsks(scope),
    deploymentId ? [] : listDeployments({ accountId }),
  ]);
  return { timeline, followups, asks, deployments, now: Date.now() };
}

export async function ScopedActivity({
  accountId,
  deploymentId,
  path,
  query,
}: {
  accountId: string;
  deploymentId?: string;
  path: string;
  query: Awaited<DetailSearch>;
}) {
  const kind = activityKinds.find((option) => option === query.kind);
  const { timeline, followups, asks, deployments, now } = await loadActivity(
    accountId,
    deploymentId,
    kind,
  );
  return (
    <ActivityPanel
      timeline={timeline}
      followups={followups}
      accountId={accountId}
      deploymentId={deploymentId}
      kind={kind}
      toolbar={
        <FilterToolbar
          path={path}
          query={toSearchParams({ ...query, tab: "activity" })}
          facets={[
            {
              name: "kind",
              label: "Activity kind",
              icon: Layers,
              value: kind,
              options: activityKinds.map((value) => ({ value, label: value })),
            },
          ]}
        />
      }
      now={now}
      asks={asks.map(({ id, title, deploymentId }) => ({
        id,
        title,
        deploymentId,
      }))}
      deployments={deployments.map(({ id, title }) => ({ id, title }))}
    />
  );
}
