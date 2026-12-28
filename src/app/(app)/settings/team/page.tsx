import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TeamSettings } from "@/components/team-settings";
import { WorkspaceHeading } from "@/components/workspace-view";
import { hasWorkspaceRole, requireCurrentWorkspaceRole } from "@/lib/rbac";
import { listWorkspaceTeam } from "@/lib/team-store";

export const metadata: Metadata = { title: "Team · Rigour" };

export default async function TeamPage() {
  const user = await requireCurrentWorkspaceRole("viewer");
  if (!user) redirect("/login");
  const team = await listWorkspaceTeam(
    user.workspaceId,
    hasWorkspaceRole(user.role, "admin"),
  );
  return (
    <>
      <WorkspaceHeading
        title="Team"
        description="See who can access this workspace and manage their roles."
      />
      <TeamSettings team={team} role={user.role} userId={user.id} />
    </>
  );
}
