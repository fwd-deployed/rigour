import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FindPatterns } from "@/components/patterns/find-patterns";
import { PatternsPixelIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listPatterns } from "@/lib/patterns/store";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Patterns" };

const link = "font-medium text-link hover:underline";
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export default async function Patterns() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const { ranAt, method, themes } = await listPatterns();
  return (
    <>
      <WorkspaceHeading
        title="Patterns"
        description="Feedback and blockers that more than one account has hit"
        actions={canEdit && <FindPatterns />}
      />
      <p className="mt-4 text-xs text-muted-foreground">
        {ranAt
          ? `Grouped ${ranAt.toISOString().slice(0, 16).replace("T", " ")} UTC by ${method}.`
          : "Not grouped yet."}
      </p>
      {!themes.length && (
        <Card className="mt-2">
          <EmptyState
            icon={PatternsPixelIcon}
            title={
              ranAt ? "No asks are shared between accounts." : "No patterns yet"
            }
            description={
              ranAt
                ? "Every customer is a snowflake for now. Check back as more asks arrive."
                : "Select Find patterns and Rigour will connect the dots across accounts."
            }
          />
        </Card>
      )}
      {themes.map((theme) => (
        <section
          key={theme.open[0]?.id ?? theme.resolved[0].id}
          aria-label={theme.title}
        >
          <Card className="mt-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-display text-sm font-semibold wrap-anywhere">
                {theme.title}
              </h2>
              <Badge variant="secondary">
                {theme.accountCount} accounts · {money.format(theme.arr)} ARR
                {theme.accountsWithoutArr > 0 &&
                  ` (${theme.accountsWithoutArr} without ARR)`}
              </Badge>
            </div>
            <p className="mt-1 flex flex-wrap gap-x-3 text-sm">
              {theme.accounts.map((account) => (
                <Link
                  key={account.id}
                  className={link}
                  href={`/accounts/${account.id}`}
                >
                  {account.name}
                </Link>
              ))}
            </p>
            {(
              [
                ["Open", theme.open],
                ["Resolved and workarounds", theme.resolved],
              ] as const
            ).map(
              ([label, items]) =>
                items.length > 0 && (
                  <div key={label} className="mt-3 text-sm">
                    <h3 className="font-semibold">{label}</h3>
                    <ul className="mt-1 space-y-1">
                      {items.map((item) => (
                        <li key={item.id} className="wrap-anywhere">
                          <Link className={link} href={item.url}>
                            {item.title}
                          </Link>{" "}
                          <span className="text-muted-foreground">
                            {item.account.name} · {item.kind} · {item.status}
                          </span>
                          {item.workaround && (
                            <p className="text-muted-foreground">
                              {item.workaround}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </Card>
        </section>
      ))}
    </>
  );
}
