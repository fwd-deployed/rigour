import type { ComponentType, ReactNode, SVGProps } from "react";
import { cn } from "@/lib/utils";

const sparks = [
  "-top-1.5 -left-1.5 size-1.5 bg-rigour-fern",
  "-top-2.5 right-2 size-1 bg-rigour-lime",
  "top-1/2 -right-2.5 size-1.5 bg-rigour-lime",
  "-bottom-2 left-3 size-1 bg-rigour-fern",
];

export function EmptyState({
  icon: Icon,
  title,
  description,
  compact = false,
  className,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  description: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center px-5 text-center",
        compact ? "gap-2.5 py-5" : "gap-4 py-10",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative grid shrink-0 place-items-center rounded-md bg-rigour-pine text-rigour-lime",
          compact ? "size-9" : "size-14",
        )}
      >
        <Icon className={compact ? "size-5" : "size-8"} />
        {sparks.map((spark) => (
          <span key={spark} className={cn("absolute", spark)} />
        ))}
      </span>
      <div className="max-w-sm space-y-1">
        <p className="font-display text-sm font-semibold text-foreground">
          {title}
        </p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
