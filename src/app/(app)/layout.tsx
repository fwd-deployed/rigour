import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { currentUser } from "@/lib/session";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");

  return (
    <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)] lg:grid-cols-[252px_minmax(0,1fr)]">
      <WorkspaceSidebar user={user} />
      <main className="mx-auto w-full min-w-0 max-w-6xl px-5 py-7 sm:px-8 lg:px-10 lg:py-9">
        {children}
      </main>
    </div>
  );
}
