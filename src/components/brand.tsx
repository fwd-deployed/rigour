import Image from "next/image";
import { cn } from "@/lib/utils";

const logos = [
  { theme: "light", visibility: "dark:hidden" },
  { theme: "dark", visibility: "hidden dark:block" },
] as const;

export function BrandLogo({ className }: { className?: string }) {
  return logos.map(({ theme, visibility }) => (
    <Image
      key={theme}
      src={`/brand/rigour-logo-${theme}.svg`}
      alt="Rigour"
      width={281}
      height={96}
      loading="eager"
      className={cn(
        "-ms-2 h-12 w-auto shrink-0 object-contain",
        visibility,
        className,
      )}
    />
  ));
}
