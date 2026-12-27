"use client";

import { LogOut, Moon, Sun } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { WorkspaceUser } from "@/lib/auth-store";
import { themeCookie, themeNames, type Theme } from "@/lib/theme";
import { tooltip } from "@/lib/tooltip";

const menuItem =
  "flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm font-medium hover:bg-secondary disabled:opacity-60";

export function SidebarAccount({
  user,
  initialTheme,
}: {
  user: WorkspaceUser;
  initialTheme: Theme;
}) {
  const accountMenuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState(initialTheme);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const otherTheme = theme === "dark" ? "light" : "dark";
  const ThemeIcon = theme === "dark" ? Moon : Sun;
  const OtherThemeIcon = theme === "dark" ? Sun : Moon;
  const switchLabel = `Switch to ${themeNames[otherTheme]}`;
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
    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 md:mt-auto">
      <button
        type="button"
        {...tooltip(
          "Account menu",
          `Account menu for ${user.name}, ${user.email}`,
        )}
        popoverTarget={accountMenuId}
        className="grid size-10 place-items-center rounded-md hover:bg-secondary"
      >
        <span
          aria-hidden
          className="grid size-7.5 place-items-center rounded-full border border-input bg-card text-[10px] font-semibold"
        >
          {initials}
        </span>
      </button>
      <button
        type="button"
        onClick={toggleTheme}
        {...tooltip(switchLabel)}
        className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <ThemeIcon aria-hidden className="size-4.5" />
      </button>
      <div
        ref={menu}
        id={accountMenuId}
        popover="auto"
        role="region"
        aria-label="Account actions"
        className="fixed inset-auto mb-2 w-60 rounded-lg border border-input bg-card p-1.5 text-foreground shadow-lg [position-area:top_span-right] [position-try-fallbacks:flip-block] not-supports-[position-area:top_span-right]:start-4 not-supports-[position-area:top_span-right]:bottom-16"
      >
        <div className="px-2.5 py-1.5">
          <p className="text-sm font-semibold" data-tooltip={user.name}>
            <span className="block truncate">{user.name}</span>
          </p>
          <p
            className="text-xs text-muted-foreground"
            data-tooltip={user.email}
          >
            <span className="block truncate">{user.email}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            toggleTheme();
            menu.current?.hidePopover();
          }}
          className={menuItem}
        >
          <OtherThemeIcon aria-hidden className="size-4" />
          {switchLabel}
        </button>
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={working}
          className={menuItem}
        >
          <LogOut aria-hidden className="size-4" />
          {working ? "Signing Out…" : "Sign Out"}
        </button>
        {error && (
          <p role="alert" className="px-2 py-1 text-xs text-destructive">
            Could not sign out. Try again.
          </p>
        )}
      </div>
    </div>
  );
}
