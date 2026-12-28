import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Breadcrumb } from "@/components/breadcrumb";
import { SendBrief } from "@/components/briefs/send-brief";
import { WatchPixelIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkspaceHeading } from "@/components/workspace-view";
import { isUuid } from "@/lib/accounts";
import { preCallBrief, triageBrief } from "@/lib/briefs/content";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Briefs" };

export default async function BriefPage({
  searchParams,
}: {
  searchParams: Promise<{ event?: string | string[] }>;
}) {
  const [user, { event }] = await Promise.all([currentUser(), searchParams]);
  if (!user) redirect("/login");
  const eventId = typeof event === "string" ? event : undefined;
  if (event !== undefined && !(eventId && isUuid(eventId))) notFound();
  const brief = eventId ? await preCallBrief(eventId) : await triageBrief();
  if (!brief) notFound();

  return (
    <>
      <Breadcrumb
        parent={{ href: "/", label: "Command Center" }}
        current={eventId ? "Pre-call brief" : "Monday triage"}
      />
      <div className="mt-3">
        <WorkspaceHeading
          title={brief.title}
          description={
            eventId
              ? "Everything to know before you join"
              : "Where to start this week"
          }
          actions={<SendBrief eventId={eventId} />}
        />
      </div>
      <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        {brief.sections.map(({ heading, items }) => (
          <section key={heading} aria-label={heading}>
            <Card className="overflow-hidden">
              <h2 className="border-b border-border px-4 py-3 font-display text-sm font-semibold">
                {heading}
              </h2>
              {items.length ? (
                <ul className="rows divide-y divide-border text-sm">
                  {items.map(({ text, url }, index) => (
                    <li key={index} className="px-4 py-2.5 wrap-anywhere">
                      {text}{" "}
                      {url && (
                        <Link
                          href={url}
                          className="font-medium text-link hover:underline"
                        >
                          Open
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  compact
                  icon={WatchPixelIcon}
                  title="None"
                  description="All quiet here. One less thing to prep."
                />
              )}
            </Card>
          </section>
        ))}
      </div>
    </>
  );
}
