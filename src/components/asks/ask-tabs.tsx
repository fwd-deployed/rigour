import type { DetailSearch } from "@/components/detail-tabs";
import {
  askKinds,
  askStatuses,
  askWaitingOnOptions,
  type AskFilters,
} from "@/lib/asks";
import { listAsks } from "@/lib/ask-store";
import { listDeployments } from "@/lib/deployment-store";
import { AsksPanel } from "./asks-panel";

export function askTabFilters(query: Awaited<DetailSearch>): AskFilters {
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
  filters,
}: {
  accountId: string;
  deploymentId?: string;
  path: string;
  filters: AskFilters;
}) {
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
      path={path}
    />
  );
}
