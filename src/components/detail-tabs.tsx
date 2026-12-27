import Link from "next/link";

export type DetailSearch = Promise<
  Record<string, string | string[] | undefined>
>;

const defaultTabs = [
  { value: "overview", label: "Overview" },
  { value: "asks", label: "Asks" },
  { value: "activity", label: "Activity" },
] as const;

export function DetailTabs({
  path,
  active,
  includeDeployments,
}: {
  path: string;
  active: unknown;
  includeDeployments?: boolean;
}) {
  const tabs = includeDeployments
    ? [
        ...defaultTabs,
        { value: "deployments", label: "Deployments" },
        { value: "context", label: "Context" },
      ]
    : defaultTabs;
  const current =
    tabs.find(({ value }) => value === active)?.value ?? "overview";
  return (
    <nav
      aria-label="Detail sections"
      className="mt-6 flex flex-wrap gap-1 border-b border-border pb-2"
    >
      {tabs.map(({ value, label }) => (
        <Link
          key={value}
          href={value === "overview" ? path : `${path}?tab=${value}`}
          aria-current={value === current ? "page" : undefined}
          className={
            value === current
              ? "rounded-md border border-border bg-secondary px-3 py-1 text-sm font-semibold text-foreground"
              : "rounded-md border border-transparent px-3 py-1 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
          }
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
