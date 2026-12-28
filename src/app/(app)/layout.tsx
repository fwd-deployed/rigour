import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { WorkspaceTopbar } from "@/components/workspace-topbar";
import {
  DESKTOP_FLOW_COOKIE,
  parseDesktopFlowCookie,
} from "@/lib/desktop-auth-handlers";
import { getExtensions } from "@/lib/extensions/registry";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { currentTheme } from "@/lib/theme-server";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (
    parseDesktopFlowCookie((await cookies()).get(DESKTOP_FLOW_COOKIE)?.value)
  ) {
    redirect("/api/auth/desktop/start");
  }

  const canEdit = hasWorkspaceRole(user.role, "member");
  const theme = await currentTheme();
  const settingsItems = await getExtensions().settingsNav.items(
    user.workspaceId,
  );

  return (
    <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <WorkspaceSidebar
        canEdit={canEdit}
        canViewAudit={hasWorkspaceRole(user.role, "admin")}
        settingsItems={settingsItems}
        user={user}
        initialTheme={theme}
      />
      <div className="min-w-0">
        <WorkspaceTopbar canEdit={canEdit} settingsItems={settingsItems} />
        <main className="mx-auto w-full min-w-0 max-w-7xl px-5 py-7 sm:px-8 lg:px-9 lg:py-9">
          {children}
        </main>
      </div>
    </div>
  );
}
