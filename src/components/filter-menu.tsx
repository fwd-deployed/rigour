"use client";

import {
  ArrowLeft,
  Check,
  ChevronRight,
  FilterX,
  ListFilter,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { tooltip } from "@/lib/tooltip";

type Chip = {
  label: string;
  value: string;
  removeHref: string;
};

export type MenuFacet = {
  name: string;
  label: string;
  icon: ReactNode;
  chip?: Chip;
  options: { label: string; href: string; selected: boolean }[];
};

const menuItem =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary";
const chipButton =
  "inline-flex min-w-0 items-center gap-1.5 rounded-s-md px-2 py-1.5 hover:bg-secondary";

export function FilterMenu({
  facets,
  searchChip,
  clearHref,
  triggerLabel,
}: {
  facets: MenuFacet[];
  searchChip?: Chip;
  clearHref: string;
  triggerLabel?: string;
}) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);
  const [selected, setSelected] = useState<string>();
  const facet = facets.find(({ name }) => name === selected);

  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    popover.current?.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, [selected]);

  function browse(name?: string) {
    focusNext.current = name !== selected;
    setSelected(name);
  }

  function remove({ label, value, removeHref }: Chip) {
    return (
      <Link
        href={removeHref}
        {...tooltip("Remove filter", `Remove filter: ${label}: ${value}`)}
        className="grid w-7 shrink-0 place-items-center rounded-e-md border-s border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X aria-hidden className="size-3.5" />
      </Link>
    );
  }

  const chipClass =
    "inline-flex min-h-8 min-w-0 items-stretch rounded-md border border-border bg-card text-xs";

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button
        type="button"
        {...tooltip("Filter", triggerLabel)}
        popoverTarget={id}
        onClick={() => browse()}
        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-sm font-medium hover:bg-secondary"
      >
        <ListFilter aria-hidden className="size-4" />
      </button>
      <div
        ref={popover}
        popover="auto"
        id={id}
        aria-label={facet ? `Filter by ${facet.label}` : "Filter by"}
        role="region"
        className="fixed inset-auto z-10 mt-2 max-h-72 w-56 overflow-auto rounded-lg border border-border bg-card p-1.5 text-foreground shadow-lg [position-area:bottom_span-right] [position-try-fallbacks:flip-inline,flip-block,flip-block_flip-inline]"
      >
        {facet ? (
          <>
            <button
              type="button"
              data-focus
              className={`${menuItem} mb-1 font-semibold`}
              onClick={() => browse()}
              aria-label={`Back to all filters from ${facet.label}`}
            >
              <ArrowLeft aria-hidden className="size-4" /> {facet.label}
            </button>
            {facet.options.length ? (
              facet.options.map(({ href, label, selected }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => popover.current?.hidePopover()}
                  className={`${menuItem} justify-between`}
                >
                  <span className="break-words">{label}</span>
                  {selected && (
                    <Check aria-hidden className="size-4 shrink-0 text-link" />
                  )}
                </Link>
              ))
            ) : (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">
                No options available
              </p>
            )}
          </>
        ) : (
          <>
            <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
              Filter By
            </p>
            {facets.map(({ name, label, icon }, index) => (
              <button
                key={name}
                type="button"
                data-focus={index === 0 ? true : undefined}
                className={menuItem}
                onClick={() => browse(name)}
              >
                {icon} {label}
                <ChevronRight
                  aria-hidden
                  className="ms-auto size-3.5 text-muted-foreground"
                />
              </button>
            ))}
          </>
        )}
      </div>
      {(searchChip || facets.some(({ chip }) => chip)) && (
        <div
          role="group"
          aria-label="Active filters"
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          {searchChip && (
            <span className={chipClass}>
              <span className="max-w-56 truncate px-2 py-1.5">
                {searchChip.label}: {searchChip.value}
              </span>
              {remove(searchChip)}
            </span>
          )}
          {facets.map(
            ({ name, label, icon, chip }) =>
              chip && (
                <span key={name} className={chipClass}>
                  <button
                    type="button"
                    popoverTarget={id}
                    onClick={() => browse(name)}
                    aria-label={`Edit filter: ${label}: ${chip.value}`}
                    className={chipButton}
                  >
                    {icon}
                    <span className="max-w-48 truncate">
                      {label}: {chip.value}
                    </span>
                  </button>
                  {remove(chip)}
                </span>
              ),
          )}
          <Link
            href={clearHref}
            {...tooltip("Clear all")}
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <FilterX aria-hidden className="size-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
