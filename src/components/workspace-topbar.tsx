"use client";

import { ChevronDown, ChevronRight, LogOut, Moon, Sun } from "lucide-react";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import type { WorkspaceUser } from "@/lib/auth-store";
import { themeCookie, themeNames, type Theme } from "@/lib/theme";
import { isWithin, workspaceLinks } from "./workspace-sidebar";

export function WorkspaceTopbar({
  user,
  initialTheme,
}: {
  user: WorkspaceUser;
  initialTheme: Theme;
}) {
  const pathname = usePathname();
  const accountMenuId = useId();
  const [theme, setTheme] = useState(initialTheme);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const section = workspaceLinks.find(({ href }) => isWithin(pathname, href));
  const otherTheme = theme === "dark" ? "light" : "dark";
  const ThemeIcon = theme === "dark" ? Moon : Sun;
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.slice(0, 1).toUpperCase())
    .join("");

  function toggleTheme() {
    setTheme(otherTheme);
    document.documentElement.classList.toggle("dark", otherTheme === "dark");
    document.cookie = `${themeCookie}=${otherTheme}; path=/; max-age=31536000; samesite=lax`;
  }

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
    <header className="flex h-14 items-center justify-between gap-4 border-b border-border px-5 sm:px-8 md:h-16 lg:px-9">
      <p className="flex min-w-0 items-center gap-2.5 text-xs font-medium">
        <span className="text-muted-foreground max-sm:hidden">Workspace</span>
        <ChevronRight aria-hidden className="size-3.5 max-sm:hidden" />
        <span className="truncate">{section?.label}</span>
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${themeNames[otherTheme]}`}
          className="flex min-h-9 items-center gap-2 rounded-md px-2.5 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <ThemeIcon aria-hidden className="size-4" />
          <span className="max-sm:hidden">{themeNames[theme]}</span>
        </button>
        <span aria-hidden className="h-6 w-px bg-border" />
        <button
          type="button"
          aria-label={`Account menu for ${user.name}, ${user.email}`}
          popoverTarget={accountMenuId}
          className="flex min-h-9 items-center gap-1.5 rounded-md px-1 hover:bg-secondary"
        >
          <span
            aria-hidden
            className="grid size-7.5 place-items-center rounded-full border border-border bg-secondary text-[10px] font-semibold"
          >
            {initials}
          </span>
          <ChevronDown aria-hidden className="size-3.5" />
        </button>
        <div
          id={accountMenuId}
          popover="auto"
          role="region"
          aria-label="Account actions"
          className="fixed inset-auto mt-2 w-56 rounded-lg border border-input bg-card p-1.5 text-foreground shadow-lg [position-area:bottom_span-left] not-supports-[position-area:bottom_span-left]:end-4 not-supports-[position-area:bottom_span-left]:top-14"
        >
          <div className="px-2.5 py-1.5">
            <p className="truncate text-sm font-semibold" title={user.name}>
              {user.name}
            </p>
            <p
              className="truncate text-xs text-muted-foreground"
              title={user.email}
            >
              {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={working}
            className="flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-60"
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
    </header>
  );
}
