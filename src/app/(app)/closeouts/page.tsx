import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReviewQueue } from "@/components/closeouts/review-queue";
import { Card } from "@/components/ui/card";
import { pendingCloseouts } from "@/lib/closeouts/store";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Call closeouts" };

export default async function CloseoutsPage() {
  if (!(await currentUser())) redirect("/login");
  const closeouts = await pendingCloseouts();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-display text-xl font-semibold">Call closeouts</h1>
      <p className="text-sm text-muted-foreground">
        Drafts from finished calls. Nothing is added to an account until you
        approve it.
      </p>
      {closeouts.map((closeout) => (
        <section key={closeout.id} aria-label={closeout.title}>
          <Card className="px-4 py-3">
            <h2 className="font-display text-base font-semibold wrap-anywhere">
              {closeout.title}
            </h2>
            <Link
              href={`/accounts/${closeout.accountId}?tab=activity`}
              className="text-sm font-medium text-link hover:underline"
            >
              {closeout.accountName}
            </Link>
            <ReviewQueue
              items={closeout.items.map(({ id, type, body, status }) => ({
                id,
                type,
                body,
                status,
              }))}
            />
          </Card>
        </section>
      ))}
      {!closeouts.length && <p className="text-sm">Nothing to review.</p>}
    </div>
  );
}
