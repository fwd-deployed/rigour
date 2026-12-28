import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Breadcrumb } from "@/components/breadcrumb";
import { NewCloseoutForm } from "@/components/closeouts/new-closeout-form";
import { WorkspaceHeading } from "@/components/workspace-view";
import { withWorkspaceDb } from "@/db/workspaces";
import { hasWorkspaceRole, requireCurrentWorkspaceRole } from "@/lib/rbac";
import { listUseCaseAccounts, listUseCases } from "@/lib/use-case-store";

export const metadata: Metadata = { title: "New call closeout" };

export default async function NewCloseoutPage() {
  const user = await requireCurrentWorkspaceRole("viewer");
  if (!user) redirect("/login");
  if (!hasWorkspaceRole(user.role, "member")) redirect("/closeouts");

  const { accounts, useCases } = await withWorkspaceDb(
    user.workspaceId,
    async () => ({
      accounts: await listUseCaseAccounts(),
      useCases: await listUseCases({}),
    }),
  );
  return (
    <>
      <Breadcrumb
        parent={{ href: "/closeouts", label: "Call closeouts" }}
        current="New closeout"
      />
      <div className="mt-3">
        <WorkspaceHeading
          title="New call closeout"
          description="Paste or upload a transcript to draft a call summary, asks, and follow-ups for review."
        />
      </div>
      <NewCloseoutForm
        accounts={accounts}
        useCases={useCases.map(({ id, accountId, title }) => ({
          id,
          accountId,
          title,
        }))}
      />
    </>
  );
}
