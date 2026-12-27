import { CircleCheck, Layers, User } from "lucide-react";
import type { DetailSearch } from "@/components/detail-tabs";
import { FilterToolbar } from "@/components/filter-toolbar";
import {
  askKinds,
  askStatuses,
  askWaitingOnOptions,
  type AskFilters,
} from "@/lib/asks";
import { listAsks } from "@/lib/ask-store";
import { listDeployments } from "@/lib/deployment-store";
import { toSearchParams } from "@/lib/filter-query";
import { AsksPanel } from "./asks-panel";

function askTabFilters(query: Awaited<DetailSearch>): AskFilters {
  return {
    kind: askKinds.find((value) => value === query.kind),
    status: askStatuses.find((value) => value === query.status),
    waitingOn: askWaitingOnOptions.find((value) => value === query.waitingOn),
  };
}

export async function ScopedAsks({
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
  const filters = askTabFilters(query);
  const [asks, deployments] = await Promise.all([
    listAsks({ ...filters, accountId, deploymentId }),
    deploymentId ? [] : listDeployments({ accountId }),
  ]);
  return (
    <AsksPanel
      asks={asks}
      accountId={accountId}
      deploymentId={deploymentId}
      deployments={deployments.map(({ id, title }) => ({ id, title }))}
      filters={filters}
      toolbar={
        <FilterToolbar
          path={path}
          query={toSearchParams({ ...query, tab: "asks" })}
          facets={[
            {
              name: "kind",
              label: "Kind",
              icon: Layers,
              value: filters.kind,
              options: askKinds.map((value) => ({ value, label: value })),
            },
            {
              name: "status",
              label: "Status",
              icon: CircleCheck,
              value: filters.status,
              options: askStatuses.map((value) => ({ value, label: value })),
            },
            {
              name: "waitingOn",
              label: "Waiting on",
              icon: User,
              value: filters.waitingOn,
              options: askWaitingOnOptions.map((value) => ({
                value,
                label: value,
              })),
            },
          ]}
        />
      }
    />
  );
}
