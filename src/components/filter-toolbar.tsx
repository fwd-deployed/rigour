import { Search, X } from "lucide-react";
import Link from "next/link";
import { queryHref, withoutFilters } from "@/lib/filter-query";

const control = "h-9 rounded-md border border-input bg-card px-2.5 text-sm";

export function FilterToolbar({
  path,
  query,
  search,
  facets,
}: {
  path: string;
  query: URLSearchParams;
  search: { label: string; placeholder: string; value?: string };
  facets: {
    name: string;
    label: string;
    allLabel: string;
    value?: string;
    options: { value: string; label: string }[];
  }[];
}) {
  const clear = withoutFilters(query, ["q", ...facets.map(({ name }) => name)]);
  const active = [
    { name: "q", label: "Search", value: search.value },
    ...facets.map(({ name, label, value, options }) => ({
      name,
      label,
      value: value
        ? (options.find((option) => option.value === value)?.label ??
          "Unavailable")
        : undefined,
    })),
  ].filter(({ value }) => value);

  return (
    <div className="space-y-2">
      <form
        key={query.toString()}
        method="get"
        action={path}
        className="flex flex-wrap items-center gap-2"
      >
        {Array.from(clear, ([name, value], index) => (
          <input key={index} type="hidden" name={name} value={value} />
        ))}
        <label className="relative min-w-40 flex-1">
          <span className="sr-only">{search.label}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground"
          />
          <input
            className={`${control} w-full ps-8`}
            name="q"
            defaultValue={search.value}
            maxLength={200}
            placeholder={search.placeholder}
          />
        </label>
        {facets.map(({ name, label, allLabel, value, options }) => (
          <label key={name} className="min-w-0">
            <span className="sr-only">{label}</span>
            <select
              className={`${control} max-w-44`}
              name={name}
              defaultValue={value ?? ""}
            >
              <option value="">{allLabel}</option>
              {value && !options.some((option) => option.value === value) && (
                <option value={value}>Unavailable</option>
              )}
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          type="submit"
          className="h-9 rounded-md bg-primary px-3 text-sm font-semibold whitespace-nowrap text-primary-foreground hover:brightness-110"
        >
          Apply filters
        </button>
      </form>
      {active.length > 0 && (
        <div
          aria-label="Active filters"
          role="group"
          className="flex flex-wrap items-center gap-2"
        >
          {active.map(({ name, label, value }) => (
            <Link
              key={name}
              href={queryHref(path, withoutFilters(query, [name]))}
              aria-label={`Remove filter: ${label}: ${value}`}
              className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs hover:bg-secondary"
            >
              <span className="truncate">
                {label}: {value}
              </span>
              <X aria-hidden className="size-3 shrink-0" />
            </Link>
          ))}
          <Link
            href={queryHref(path, clear)}
            className="inline-flex min-h-7 items-center px-1 text-xs font-medium text-primary hover:underline"
          >
            Clear all
          </Link>
        </div>
      )}
    </div>
  );
}
