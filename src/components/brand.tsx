import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      fill="none"
      className={cn("size-9 shrink-0", className)}
    >
      <rect width="40" height="40" rx="10" fill="currentColor" />
      <path
        d="M12 27V13h7a4.5 4.5 0 0 1 0 9h-7m7 0 5 5m3-13h1m3 0h1"
        stroke="#fff"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
