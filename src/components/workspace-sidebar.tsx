"use client";

import { ChevronsUpDown, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import {
  AccountsIcon,
  CommandCenterIcon,
  DeploymentsIcon,
  ProductFeedbackIcon,
} from "./icons";
import type { WorkspaceUser } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand";
import { CommandPalette } from "./command-palette/command-palette";

const links = [
  { href: "/", label: "Command Center", icon: CommandCenterIcon },
  { href: "/accounts", label: "Accounts", icon: AccountsIcon },
  { href: "/deployments", label: "Deployments", icon: DeploymentsIcon },
  { href: "/feedback", label: "Product Feedback", icon: ProductFeedbackIcon },
];

export function WorkspaceSidebar({ user }: { user: WorkspaceUser }) {
  const pathname = usePathname();
  const accountMenuId = useId();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.slice(0, 1).toUpperCase())
    .join("");

  async function signOut() {
    setError(false);
    setWorking(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (response.ok) {
        window.location.replace("/login");
        return;
      }
    } catch {}
    setWorking(false);
    setError(true);
  }

  return (
    <aside className="flex flex-col border-b border-border bg-card px-4 py-4 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0 md:px-5 md:py-6">
      <Link href="/" className="w-fit rounded-lg">
        <BrandLogo />
      </Link>
      <CommandPalette />
      <p className="mt-6 mb-2 px-2 text-xs font-semibold tracking-[.12em] text-muted-foreground uppercase">
        Workspace
      </p>
      <nav
        aria-label="Workspace navigation"
        className="grid grid-cols-2 gap-1 md:grid-cols-1"
      >
        {links.map(({ href, label, icon: Icon }) => {
          const exact = pathname === href;
          const active =
            exact || (href !== "/" && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              aria-current={exact ? "page" : active ? "location" : undefined}
              className={cn(
                "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted",
                active && "bg-accent text-accent-foreground hover:bg-accent",
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-4 border-t border-border pt-3 md:mt-auto">
        <button
          type="button"
          aria-label={`Account menu for ${user.name}, ${user.email}`}
          popoverTarget={accountMenuId}
          className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-muted"
        >
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-xs font-bold text-primary"
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-sm font-semibold"
              title={user.name}
            >
              {user.name}
            </span>
            <span
              className="block truncate text-xs text-muted-foreground"
              title={user.email}
            >
              {user.email}
            </span>
          </span>
          <ChevronsUpDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
        </button>
        <div
          id={accountMenuId}
          popover="auto"
          role="region"
          aria-label="Account actions"
          className="fixed inset-auto mb-2 w-48 rounded-lg border border-border bg-card p-1.5 text-foreground shadow-lg [position-area:top_span-right] [position-try-fallbacks:flip-block] md:not-supports-[position-area:top_span-right]:start-4 md:not-supports-[position-area:top_span-right]:bottom-16"
        >
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={working}
            className="flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-sm font-medium hover:bg-muted disabled:opacity-60"
          >
            <LogOut aria-hidden className="size-4" />
            {working ? "Signing out…" : "Sign out"}
          </button>
          {error && (
            <p role="alert" className="px-2 py-1 text-xs text-destructive">
              Could not sign out. Try again.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
