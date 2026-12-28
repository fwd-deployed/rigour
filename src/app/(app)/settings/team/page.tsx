import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CloseoutSettings } from "@/components/closeouts/closeout-settings";
import { TeamSettings } from "@/components/team-settings";
import { WorkspaceHeading } from "@/components/workspace-view";
import { withWorkspaceDb } from "@/db/workspaces";
import { indexApprovedCloseouts } from "@/lib/closeouts/settings";
import { hasWorkspaceRole, requireCurrentWorkspaceRole } from "@/lib/rbac";
import { listWorkspaceTeam } from "@/lib/team-store";

export const metadata: Metadata = { title: "Team · Rigour" };

export default async function TeamPage() {
  const user = await requireCurrentWorkspaceRole("viewer");
  if (!user) redirect("/login");
  const isAdmin = hasWorkspaceRole(user.role, "admin");
  const [team, enabled] = await Promise.all([
    listWorkspaceTeam(user.workspaceId, isAdmin),
    isAdmin ? withWorkspaceDb(user.workspaceId, indexApprovedCloseouts) : false,
  ]);
  return (
    <>
      <WorkspaceHeading
        title="Team"
        description="See who can access this workspace and manage their roles."
      />
      <TeamSettings team={team} role={user.role} userId={user.id} />
      {isAdmin && <CloseoutSettings enabled={enabled} />}
    </>
  );
}
