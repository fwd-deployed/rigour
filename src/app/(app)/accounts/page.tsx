import { HeartPulse, Layers, User } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountActions } from "@/components/accounts/account-actions";
import {
  AccountActivity,
  HealthStatus,
} from "@/components/accounts/account-display";
import { FilterToolbar } from "@/components/filter-toolbar";
import { AccountsPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listAccountOwners, listAccounts } from "@/lib/account-store";
import { parseAccountFilters } from "@/lib/account-validation";
import { formatArr, healthValues, tierValues } from "@/lib/accounts";
import { toSearchParams } from "@/lib/filter-query";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

const columns = [
  "Account",
  "Tier",
  "Health",
  "FDE Owner",
  "ARR",
  "Last Activity",
  "Actions",
];

export default async function Accounts({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const query = toSearchParams(await searchParams);
  let filters;
  try {
    filters = parseAccountFilters(query);
  } catch {
    redirect("/accounts");
  }
  const [accounts, owners] = await Promise.all([
    listAccounts(filters),
    listAccountOwners(),
  ]);
  const filtered = Object.values(filters).some(Boolean);
  const facets = [
    {
      name: "health",
      label: "Health",
      icon: HeartPulse,
      value: filters.health,
      options: healthValues.map((value) => ({ value, label: value })),
    },
    {
      name: "tier",
      label: "Tier",
      icon: Layers,
      value: filters.tier,
      options: tierValues.map((value) => ({ value, label: value })),
    },
    {
      name: "owner",
      label: "FDE Owner",
      icon: User,
      value: filters.owner,
      options: owners.map(({ id, name }) => ({ value: id, label: name })),
    },
  ];

  return (
    <>
      <WorkspaceHeading
        title="Accounts"
        description="Customer health, owners, and activity"
        actions={
          canEdit && <AccountActions owners={owners} defaultOwner={user.id} />
        }
      />
      <div className="mt-4 mb-2">
        <FilterToolbar
          path="/accounts"
          query={query}
          search={{
            label: "Search accounts",
            placeholder: "Name or domain",
            value: filters.q,
          }}
          facets={facets}
        />
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
        </p>
        <p>Quiet: No activity in over 7 days</p>
      </div>
      <Card className="frame overflow-hidden">
        {accounts.length ? (
          <div className="min-w-0 max-w-full overflow-x-auto">
            <table
              aria-label="Accounts"
              className="w-full min-w-190 text-left text-sm"
            >
              <thead className="bg-secondary/70 text-xs text-muted-foreground">
                <tr>
                  {columns.map((column) => (
                    <th
                      className="px-3 py-3 font-semibold first:ps-4 last:pe-4"
                      scope="col"
                      key={column}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="rows divide-y divide-border">
                {accounts.map((account) => (
                  <tr
                    key={account.id}
                    className="align-middle hover:bg-secondary/30"
                  >
                    <th scope="row" className="px-3 py-3 ps-4 font-normal">
                      <Link
                        className="block font-semibold text-foreground hover:text-link hover:underline"
                        href={`/accounts/${account.id}`}
                      >
                        {account.name}
                        {account.domain && (
                          <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                            {account.domain}
                          </span>
                        )}
                      </Link>
                    </th>
                    <td className="px-3 py-3 text-muted-foreground">
                      {account.tier}
                    </td>
                    <td className="px-3 py-3">
                      <HealthStatus health={account.health} />
                    </td>
                    <td className="px-3 py-3">{account.fdeOwner.name}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {formatArr(account.arr)}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <AccountActivity
                        value={account.lastActivityAt}
                        emphasizeQuiet={account.health === "Green"}
                      />
                    </td>
                    <td className="px-3 py-3 pe-4">
                      {canEdit && (
                        <AccountActions account={account} owners={owners} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={AccountsPixelIcon}
            title={
              filtered ? "No accounts match these filters" : "No accounts yet"
            }
            description={
              filtered
                ? "Nobody fits that description. Try fewer filters."
                : "Add your first account and this table starts earning its keep."
            }
          />
        )}
      </Card>
    </>
  );
}
