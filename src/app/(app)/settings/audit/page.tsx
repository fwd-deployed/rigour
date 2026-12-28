import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspaceHeading } from "@/components/workspace-view";
import { listAuditEvents } from "@/lib/audit";
import { requireCurrentWorkspaceRole } from "@/lib/rbac";

export const metadata: Metadata = { title: "Audit · Rigour" };

export default async function AuditPage() {
  const user = await requireCurrentWorkspaceRole("admin");
  if (!user) redirect("/settings/team");
  const events = await listAuditEvents(user.workspaceId);

  return (
    <>
      <WorkspaceHeading
        title="Audit"
        description="The 100 most recent security events in this workspace."
      />
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No audit events yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                {["Time (UTC)", "Action", "Actor ID", "Target", "Details"].map(
                  (label) => (
                    <th key={label} scope="col" className="px-4 py-3">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y">
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="whitespace-nowrap px-4 py-3">
                    <time dateTime={event.createdAt.toISOString()}>
                      {event.createdAt
                        .toISOString()
                        .replace("T", " ")
                        .slice(0, 19)}
                    </time>
                  </td>
                  <td className="px-4 py-3">{event.action}</td>
                  <td className="px-4 py-3">{event.actorId ?? "—"}</td>
                  <td className="px-4 py-3">{event.target ?? "—"}</td>
                  <td className="px-4 py-3">
                    {Object.keys(event.metadata).length
                      ? JSON.stringify(event.metadata)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
