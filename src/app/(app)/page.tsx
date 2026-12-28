import { redirect } from "next/navigation";
import { TriageDashboard } from "@/components/command-center/triage-dashboard";
import { getCommandCenter } from "@/lib/command-center";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

export default async function CommandCenter({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string | string[] }>;
}) {
  const [user, query] = await Promise.all([currentUser(), searchParams]);
  if (!user) redirect("/login");
  const scope = query.scope === "mine" ? "mine" : "all";
  const data = await getCommandCenter(scope, user.id);
  return (
    <TriageDashboard
      canEdit={hasWorkspaceRole(user.role, "member")}
      key={scope}
      scope={scope}
      data={data}
    />
  );
}
