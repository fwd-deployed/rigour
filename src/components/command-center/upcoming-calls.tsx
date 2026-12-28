import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { UseCaseLink } from "@/components/use-cases/use-case-display";
import { WatchPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { accountLinkOut } from "@/lib/accounts";
import type { CommandCenterData } from "@/lib/command-center";

const link = "font-medium text-link hover:underline";
const startTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function UpcomingCalls({
  calls,
}: {
  calls: CommandCenterData["calls"];
}) {
  return (
    <section className="mt-6" aria-labelledby="upcoming-calls-title">
      <Card className="overflow-hidden">
        <header className="flex items-center gap-2 px-4 py-3">
          <CalendarClock aria-hidden className="size-4 text-muted-foreground" />
          <h2
            id="upcoming-calls-title"
            className="flex-1 font-display text-base font-semibold"
          >
            Upcoming Calls
          </h2>
          <Link className={`${link} text-xs`} href="/briefs">
            Monday triage
          </Link>
          <span className="text-xs text-muted-foreground">{calls.length}</span>
        </header>
        {calls.length ? (
          <ul className="rows divide-y divide-border border-t border-border">
            {calls.map((call) => {
              const url = accountLinkOut(call.url);
              const meeting = accountLinkOut(call.meetingUrl);
              return (
                <li key={call.id} className="space-y-1.5 px-4 py-3">
                  <p className="text-sm font-medium wrap-anywhere">
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        {call.title}
                      </a>
                    ) : (
                      call.title
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <time dateTime={call.startsAt.toISOString()}>
                      {startTime.format(call.startsAt)} UTC
                    </time>
                    <Link
                      className={link}
                      href={`/accounts/${call.account.id}`}
                    >
                      {call.account.name}
                    </Link>
                    {call.useCase && <UseCaseLink {...call.useCase} />}
                    {call.contacts.length > 0 && (
                      <span>With {call.contacts.join(", ")}</span>
                    )}
                    <Link className={link} href={`/briefs?event=${call.id}`}>
                      Pre-call brief
                    </Link>
                    {meeting && (
                      <a
                        className={link}
                        href={meeting}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Join call
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            compact
            icon={WatchPixelIcon}
            title="No upcoming customer calls."
            description={
              <>
                A rare open calendar.{" "}
                <Link className={link} href="/integrations">
                  Sync a calendar
                </Link>
              </>
            }
            className="border-t border-border"
          />
        )}
      </Card>
    </section>
  );
}
