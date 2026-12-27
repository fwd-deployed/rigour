import Link from "next/link";
import { redirect } from "next/navigation";
import { FindPatterns } from "@/components/patterns/find-patterns";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listPatterns } from "@/lib/patterns/store";
import { currentUser } from "@/lib/session";

const link = "font-medium text-link hover:underline";
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export default async function Patterns() {
  if (!(await currentUser())) redirect("/login");
  const { ranAt, method, themes } = await listPatterns();
  return (
    <>
      <WorkspaceHeading
        title="Patterns"
        description="Feedback and blockers that more than one account has hit"
      />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {ranAt
            ? `Grouped ${ranAt.toISOString().slice(0, 16).replace("T", " ")} UTC by ${method}.`
            : "Not grouped yet."}
        </p>
        <FindPatterns />
      </div>
      {ranAt && !themes.length && (
        <p className="mt-4 text-sm text-muted-foreground">
          No asks are shared between accounts.
        </p>
      )}
      {themes.map((theme) => (
        <section
          key={theme.open[0]?.id ?? theme.resolved[0].id}
          aria-label={theme.title}
        >
          <Card className="mt-4 p-5">
            <h2 className="font-semibold wrap-anywhere">{theme.title}</h2>
            <p className="mt-1 text-sm">
              {theme.accountCount} accounts · {money.format(theme.arr)} ARR
              {theme.accountsWithoutArr > 0 &&
                ` (${theme.accountsWithoutArr} without ARR)`}
            </p>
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
