import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReviewQueue } from "@/components/closeouts/review-queue";
import { CloseoutsPixelIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkspaceHeading } from "@/components/workspace-view";
import { withWorkspaceDb } from "@/db/workspaces";
import { pendingCloseouts } from "@/lib/closeouts/store";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Call closeouts" };

export default async function CloseoutsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const closeouts = await withWorkspaceDb(user.workspaceId, pendingCloseouts);

  return (
    <>
      <WorkspaceHeading
        title="Call closeouts"
        description="Drafts from finished calls. Nothing is added to an account until you approve it."
        actions={
          canEdit && (
            <Link
              href="/closeouts/new"
              className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
            >
              New closeout
            </Link>
          )
        }
      />
      <div className="mt-6 space-y-4">
        {closeouts.map((closeout) => (
          <section key={closeout.id} aria-label={closeout.title}>
            <Card className="overflow-hidden">
              <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3">
                <h2 className="font-display text-sm font-semibold wrap-anywhere">
                  {closeout.title}
                </h2>
                <Link
                  href={`/accounts/${closeout.accountId}?tab=activity`}
                  className="text-sm font-medium text-link hover:underline"
                >
                  {closeout.accountName}
                </Link>
              </header>
              <div className="px-4 pb-2">
                <ReviewQueue
                  canEdit={canEdit}
                  items={closeout.items.map(({ id, type, body, status }) => ({
                    id,
                    type,
                    body,
                    status,
                  }))}
                />
              </div>
            </Card>
          </section>
        ))}
        {!closeouts.length && (
          <Card>
            <EmptyState
              icon={CloseoutsPixelIcon}
              title="Nothing to review"
              description="Every call is wrapped up. When your next one ends, its follow-ups and asks land here for a thumbs-up."
            />
          </Card>
        )}
      </div>
    </>
  );
}
