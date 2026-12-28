import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { WorkspaceTopbar } from "@/components/workspace-topbar";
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

  const canEdit = hasWorkspaceRole(user.role, "member");
  const theme = await currentTheme();

  return (
    <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <WorkspaceSidebar canEdit={canEdit} user={user} initialTheme={theme} />
      <div className="min-w-0">
        <WorkspaceTopbar canEdit={canEdit} />
        <main className="mx-auto w-full min-w-0 max-w-7xl px-5 py-7 sm:px-8 lg:px-9 lg:py-9">
          {children}
        </main>
      </div>
    </div>
  );
}
