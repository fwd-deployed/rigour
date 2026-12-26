import { ChevronRight } from "lucide-react";
import Link from "next/link";

export function Breadcrumb({
  parent,
  current,
}: {
  parent: { href: string; label: string };
  current: string;
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-2 text-sm text-muted-foreground">
        <li className="shrink-0">
          <Link
            href={parent.href}
            className="font-medium text-primary hover:underline"
          >
            {parent.label}
          </Link>
        </li>
        <li className="flex min-w-0 items-center gap-2" aria-current="page">
          <ChevronRight aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{current}</span>
        </li>
      </ol>
    </nav>
  );
}
