"use client";

import { ChevronRight } from "lucide-react";
import { usePathname } from "next/navigation";
import { ContextAgent } from "./agent/context-agent";
import { isWithin, workspaceLinks } from "./workspace-sidebar";
import type { SettingsNavItem } from "@/lib/extensions/types";

export function WorkspaceTopbar({
  canEdit,
  settingsItems,
}: {
  canEdit: boolean;
  settingsItems: SettingsNavItem[];
}) {
  const pathname = usePathname();
  const section = [...workspaceLinks, ...settingsItems].find(({ href }) =>
    isWithin(pathname, href),
  );

  return (
    <header className="flex h-12 items-center justify-between gap-3 border-b border-border px-5 sm:px-8 md:h-16 lg:px-9">
      <p className="flex min-w-0 items-center gap-2.5 text-xs font-medium">
        <span className="text-muted-foreground">Workspace</span>
        <ChevronRight aria-hidden className="size-3.5" />
        <span className="truncate">
          {section?.label ?? (pathname === "/briefs" && "Pre-call briefs")}
        </span>
      </p>
      <ContextAgent canEdit={canEdit} />
    </header>
  );
}
