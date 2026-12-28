import { Layers } from "lucide-react";
import type { DetailSearch } from "@/components/detail-tabs";
import { FilterToolbar } from "@/components/filter-toolbar";
import { activityKinds, type ActivityFilters } from "@/lib/activities";
import { listActivities } from "@/lib/activity-store";
import { listAsks } from "@/lib/ask-store";
import { listUseCases } from "@/lib/use-case-store";
import { toSearchParams } from "@/lib/filter-query";
import { ActivityPanel } from "./activity-panel";

async function loadActivity(
  accountId: string,
  useCaseId: string | undefined,
  kind: ActivityFilters["kind"],
) {
  const scope = { accountId, useCaseId };
  const [timeline, followups, asks, useCases] = await Promise.all([
    listActivities({ ...scope, kind }),
    listActivities({ ...scope, openFollowups: true }),
    listAsks(scope),
    useCaseId ? [] : listUseCases({ accountId }),
  ]);
  return { timeline, followups, asks, useCases, now: Date.now() };
}

export async function ScopedActivity({
  canEdit,
  accountId,
  useCaseId,
  path,
  query,
}: {
  canEdit: boolean;
  accountId: string;
  useCaseId?: string;
  path: string;
  query: Awaited<DetailSearch>;
}) {
  const kind = activityKinds.find((option) => option === query.kind);
  const { timeline, followups, asks, useCases, now } = await loadActivity(
    accountId,
    useCaseId,
    kind,
  );
  return (
    <ActivityPanel
      canEdit={canEdit}
      timeline={timeline}
      followups={followups}
      accountId={accountId}
      useCaseId={useCaseId}
      kind={kind}
      toolbar={
        <FilterToolbar
          path={path}
          query={toSearchParams({ ...query, tab: "activity" })}
          facets={[
            {
              name: "kind",
              label: "Activity Kind",
              icon: Layers,
              value: kind,
              options: activityKinds.map((value) => ({ value, label: value })),
            },
          ]}
        />
      }
      now={now}
      asks={asks.map(({ id, title, useCaseId }) => ({
        id,
        title,
        useCaseId,
      }))}
      useCases={useCases.map(({ id, title }) => ({ id, title }))}
    />
  );
}
