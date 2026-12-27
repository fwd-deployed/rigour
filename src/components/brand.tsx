import Image from "next/image";
import { cn } from "@/lib/utils";

export function BrandLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/rigour-logo-light.svg"
      alt="Rigour"
      width={281}
      height={96}
      loading="eager"
      className={cn("-ms-2 h-12 w-auto shrink-0 object-contain", className)}
    />
  );
}
