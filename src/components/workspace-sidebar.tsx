"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AccountsPixelIcon,
  CloseoutsPixelIcon,
  CommandCenterPixelIcon,
  DeploymentsPixelIcon,
  IntegrationsPixelIcon,
  PatternsPixelIcon,
  ProductFeedbackPixelIcon,
  TeamPixelIcon,
  UseCasesPixelIcon,
} from "./icons";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand";
import { CommandPalette } from "./command-palette/command-palette";
import type { WorkspaceUser } from "@/lib/auth-store";
import type { Theme } from "@/lib/theme";
import { SidebarAccount } from "./sidebar-account";

export const workspaceLinks = [
  { href: "/", label: "Command Center", icon: CommandCenterPixelIcon },
  { href: "/accounts", label: "Accounts", icon: AccountsPixelIcon },
  { href: "/use-cases", label: "Use Cases", icon: UseCasesPixelIcon },
  { href: "/deployments", label: "Deployments", icon: DeploymentsPixelIcon },
  {
    href: "/feedback",
    label: "Product Feedback",
    icon: ProductFeedbackPixelIcon,
  },
  { href: "/patterns", label: "Patterns", icon: PatternsPixelIcon },
  { href: "/closeouts", label: "Call Closeouts", icon: CloseoutsPixelIcon },
  {
    href: "/settings/integrations",
    label: "Integrations",
    icon: IntegrationsPixelIcon,
  },
  { href: "/settings/team", label: "Team", icon: TeamPixelIcon },
  { href: "/settings/audit", label: "Audit", icon: ShieldCheck },
];

export function isWithin(pathname: string, href: string) {
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

export function WorkspaceSidebar({
  canEdit,
  canViewAudit = false,
  user,
  initialTheme = "light",
}: {
  canEdit: boolean;
  canViewAudit?: boolean;
  user: WorkspaceUser;
  initialTheme?: Theme;
}) {
  const pathname = usePathname();

  return (
    <aside className="flex flex-col border-b border-border bg-sidebar px-4 py-4 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0 md:py-6">
      <Link href="/" className="w-fit rounded-lg">
        <BrandLogo />
      </Link>
      <CommandPalette canEdit={canEdit} />
      <nav
        aria-label="Workspace navigation"
        className="mt-3 grid grid-cols-2 gap-1 md:grid-cols-1"
      >
        {workspaceLinks.map(({ href, label, icon: Icon }) => {
          if (href === "/settings/audit" && !canViewAudit) return null;
          const exact = pathname === href;
          const active = isWithin(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={exact ? "page" : active ? "location" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-md border border-transparent px-2.5 py-2 text-[13px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground",
                active &&
                  "border-border bg-secondary font-semibold text-foreground",
              )}
            >
              <Icon aria-hidden className="size-5.5 shrink-0" /> {label}
            </Link>
          );
        })}
      </nav>
      <SidebarAccount user={user} initialTheme={initialTheme} />
    </aside>
  );
}
