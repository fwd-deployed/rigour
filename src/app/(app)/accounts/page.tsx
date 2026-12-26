import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountActions } from "@/components/accounts/account-actions";
import {
  AccountActivity,
  HealthBadge,
} from "@/components/accounts/account-display";
import { AccountsIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listAccountOwners, listAccounts } from "@/lib/account-store";
import { parseAccountFilters } from "@/lib/account-validation";
import { formatArr, healthValues, tierValues } from "@/lib/accounts";
import { currentUser } from "@/lib/session";

const columns = [
  "Account",
  "Tier",
  "Health",
  "FDE owner",
  "ARR",
  "Last activity",
  "Actions",
];
const inputClass =
  "mt-1.5 block w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm";

export default async function Accounts({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) query.set(key, first);
  }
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
  const selects = [
    {
      key: "health",
      label: "Health",
      value: filters.health,
      options: healthValues.map((value) => ({ value, label: value })),
    },
    {
      key: "tier",
      label: "Tier",
      value: filters.tier,
      options: tierValues.map((value) => ({ value, label: value })),
    },
    {
      key: "owner",
      label: "FDE owner",
      value: filters.owner,
      options: owners.map(({ id, name }) => ({ value: id, label: name })),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <WorkspaceHeading
          title="Accounts"
          description="Track customer health, field ownership, and the last touch across your workspace."
        />
        <AccountActions owners={owners} defaultOwner={user.id} />
      </div>
      <Card className="mt-6 p-4">
        <form
          method="get"
          action="/accounts"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="min-w-40 flex-1 text-xs font-semibold">
            Search accounts
            <input
              name="q"
              placeholder="Name or domain"
              defaultValue={filters.q}
              maxLength={200}
              className={inputClass}
            />
          </label>
          {selects.map(({ key, label, value, options }) => (
            <label className="min-w-24 text-xs font-semibold" key={key}>
              {label}
              <select
                name={key}
                defaultValue={value ?? ""}
                className={inputClass}
              >
                <option value="">All</option>
                {options.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="submit"
            className="min-h-9 rounded-md border border-border bg-secondary px-3 text-sm font-medium hover:brightness-95"
          >
            Apply filters
          </button>
          {filtered && (
            <Link
              href="/accounts"
              className="inline-flex min-h-9 items-center text-sm text-primary hover:underline"
            >
              Clear filters
            </Link>
          )}
        </form>
      </Card>
      <div className="mt-5 mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
        </p>
        <p>
          <Badge variant="warning">Quiet</Badge> Last activity more than 7 days
          ago
        </p>
      </div>
      <Card className="overflow-hidden">
        {accounts.length ? (
          <div className="overflow-x-auto">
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
              <tbody className="divide-y divide-border">
                {accounts.map((account) => (
                  <tr
                    key={account.id}
                    className="align-middle hover:bg-secondary/30"
                  >
                    <th scope="row" className="px-3 py-3 ps-4 font-normal">
                      <Link
                        className="block font-semibold text-foreground hover:text-primary hover:underline"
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
                    <td className="px-3 py-3">
                      <Badge variant="outline">{account.tier}</Badge>
                    </td>
                    <td className="px-3 py-3">
                      <HealthBadge health={account.health} />
                    </td>
                    <td className="px-3 py-3">{account.fdeOwner.name}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {formatArr(account.arr)}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <AccountActivity value={account.lastActivityAt} />
                    </td>
                    <td className="px-3 py-3 pe-4">
                      <AccountActions account={account} owners={owners} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-12 text-center">
            <AccountsIcon
              aria-hidden
              className="mx-auto mb-3 size-6 text-primary"
            />
            <h2 className="font-semibold">
              {filtered ? "No accounts match these filters" : "No accounts yet"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {filtered
                ? "Try broadening your search or clearing filters."
                : "Create an account to start tracking customer work."}
            </p>
          </div>
        )}
      </Card>
    </>
  );
}
