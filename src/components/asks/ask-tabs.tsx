import Link from "next/link";
import {
  askKinds,
  askStatuses,
  askWaitingOnOptions,
  type AskFilters,
} from "@/lib/asks";
import { listAsks } from "@/lib/ask-store";
import { listDeployments } from "@/lib/deployment-store";
import { AsksPanel } from "./asks-panel";

export type DetailSearch = Promise<
  Record<string, string | string[] | undefined>
>;

export function askTabFilters(query: Awaited<DetailSearch>): AskFilters {
  return {
    kind: askKinds.find((value) => value === query.kind),
    status: askStatuses.find((value) => value === query.status),
    waitingOn: askWaitingOnOptions.find((value) => value === query.waitingOn),
  };
}

export function AskTabs({ path, active }: { path: string; active: boolean }) {
  return (
    <nav
      aria-label="Detail sections"
      className="mt-6 flex gap-5 border-b border-border"
    >
      {[
        { label: "Overview", href: path, selected: !active },
        { label: "Asks", href: `${path}?tab=asks`, selected: active },
      ].map(({ label, href, selected }) => (
        <Link
          key={label}
          href={href}
          aria-current={selected ? "page" : undefined}
          className={
            selected
              ? "border-b-2 border-primary px-1 pb-2 text-sm font-semibold text-primary"
              : "px-1 pb-2 text-sm font-medium text-muted-foreground hover:text-primary"
          }
        >
          {label}
        </Link>
      ))}
    </nav>
  );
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
