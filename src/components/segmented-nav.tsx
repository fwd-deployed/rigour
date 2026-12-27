import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SegmentedNav({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: ReactNode; active: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1"
    >
      {items.map(({ href, label, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium",
            active
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:bg-secondary",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
