import { ArrowRight, Search, type LucideIcon } from "lucide-react";
import { FilterMenu } from "@/components/filter-menu";
import { queryHref, withoutFilters } from "@/lib/filter-query";
import { tooltip } from "@/lib/tooltip";

const control = "h-9 rounded-md border border-input bg-card px-2.5 text-sm";

export function FilterToolbar({
  path,
  query,
  search,
  facets,
  triggerLabel,
}: {
  path: string;
  query: URLSearchParams;
  search?: { label: string; placeholder: string; value?: string };
  triggerLabel?: string;
  facets: {
    name: string;
    label: string;
    icon: LucideIcon;
    value?: string;
    options: { value: string; label: string }[];
  }[];
}) {
  const hrefWithout = (name: string) =>
    queryHref(path, withoutFilters(query, [name]));
  const fields = withoutFilters(query, ["q"]);
  const menu = facets.map(({ name, label, icon: Icon, value, options }) => ({
    name,
    label,
    icon: (
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    ),
    chip: value
      ? {
          label,
          value:
            options.find((option) => option.value === value)?.label ??
            "Unavailable",
          removeHref: hrefWithout(name),
        }
      : undefined,
    options: options.map((option) => {
      const next = new URLSearchParams(query);
      next.set(name, option.value);
      return {
        label: option.label,
        href: queryHref(path, next),
        selected: option.value === value,
      };
    }),
  }));

  return (
    <div className="flex flex-wrap items-center gap-2">
      {search && (
        <form
          key={`search:${query}`}
          method="get"
          action={path}
          className="flex flex-[1_1_16rem] items-center gap-2 sm:max-w-83"
        >
          {Array.from(fields, ([name, value], index) => (
            <input key={index} type="hidden" name={name} value={value} />
          ))}
          <label className="relative min-w-0 flex-1">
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
          <button
            type="submit"
            className={`${control} font-medium whitespace-nowrap hover:bg-secondary`}
            {...tooltip("Search", "Apply filters")}
          >
            <ArrowRight aria-hidden className="size-4" />
          </button>
        </form>
      )}
      <FilterMenu
        key={`facets:${query}`}
        facets={menu}
        triggerLabel={triggerLabel}
        searchChip={
          search?.value
            ? {
                label: "Search",
                value: search.value,
                removeHref: hrefWithout("q"),
              }
            : undefined
        }
        clearHref={queryHref(
          path,
          withoutFilters(query, [
            ...(search ? ["q"] : []),
            ...facets.map(({ name }) => name),
          ]),
        )}
      />
    </div>
  );
}
