import Link from "next/link";

export type DetailSearch = Promise<
  Record<string, string | string[] | undefined>
>;

const tabs = [
  { value: "overview", label: "Overview" },
  { value: "asks", label: "Asks" },
  { value: "activity", label: "Activity" },
] as const;

export function DetailTabs({
  path,
  active,
}: {
  path: string;
  active: unknown;
}) {
  const current =
    tabs.find(({ value }) => value === active)?.value ?? "overview";
  return (
    <nav
      aria-label="Detail sections"
      className="mt-6 flex gap-5 border-b border-border"
    >
      {tabs.map(({ value, label }) => (
        <Link
          key={value}
          href={value === "overview" ? path : `${path}?tab=${value}`}
          aria-current={value === current ? "page" : undefined}
          className={
            value === current
              ? "-mb-px border-b-2 border-primary px-1 pb-2 text-sm font-semibold text-primary"
              : "-mb-px border-b-2 border-transparent px-1 pb-2 text-sm font-medium text-muted-foreground hover:text-primary"
          }
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
