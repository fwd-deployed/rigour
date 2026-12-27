import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tooltip } from "@/lib/tooltip";

export function SegmentedNav({
  label,
  items,
}: {
  label: string;
  items: {
    href: string;
    name: string;
    label: ReactNode;
    active: boolean;
  }[];
}) {
  return (
    <nav
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary p-0.75"
    >
      {items.map(({ href, name, label, active }) => (
        <Link
          key={href}
          href={href}
          {...tooltip(name)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1.5 text-xs font-semibold",
            active
              ? "border-border bg-card text-foreground"
              : "text-muted-foreground hover:bg-card",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
