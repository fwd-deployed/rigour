import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SendBrief } from "@/components/briefs/send-brief";
import { Card } from "@/components/ui/card";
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
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-display text-xl font-semibold wrap-anywhere">
        {brief.title}
      </h1>
      <SendBrief eventId={eventId} />
      {brief.sections.map(({ heading, items }) => (
        <section key={heading} aria-label={heading}>
          <Card className="px-4 py-3">
            <h2 className="font-display text-base font-semibold">{heading}</h2>
            {items.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {items.map(({ text, url }, index) => (
                  <li key={index} className="wrap-anywhere">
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
              <p className="mt-2 text-sm text-muted-foreground">None</p>
            )}
          </Card>
        </section>
      ))}
    </div>
  );
}
