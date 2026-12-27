import Link from "next/link";
import Markdown from "react-markdown";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { accountMarkdownUrl } from "@/lib/accounts";
import {
  formatGoLive,
  goLiveHorizon,
  type DeploymentStage,
} from "@/lib/deployments";

export function GoLiveDate({
  date,
  empty = "Not set",
  now = new Date(),
  showHorizon = false,
  stage,
}: {
  date: string | null;
  empty?: string;
  now?: Date;
  showHorizon?: boolean;
  stage?: DeploymentStage;
}) {
  if (!date && !stage) return <>{empty}</>;
  const horizon = date ? goLiveHorizon(date, now) : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
      {horizon?.overdue && <Badge variant="danger">{horizon.text}</Badge>}
      {stage && <span>{stage}</span>}
      {date ? (
        <time dateTime={date}>{formatGoLive(date)}</time>
      ) : (
        <span>{empty}</span>
      )}
      {showHorizon && horizon && !horizon.overdue && (
        <span className="text-muted-foreground">{horizon.text}</span>
      )}
    </span>
  );
}

export function DeploymentLink({ id, title }: { id: string; title: string }) {
  return (
    <Link
      href={`/deployments/${id}`}
      className="font-semibold break-words text-foreground hover:text-primary hover:underline"
    >
      {title}
    </Link>
  );
}

export function DeploymentNotes({
  title,
  value,
}: {
  title: string;
  value: string | null;
}) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {value ? (
        <div className="space-y-3 text-sm leading-relaxed break-words text-muted-foreground [&_a]:text-primary [&_a]:underline [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ms-5 [&_ol]:list-decimal [&_pre]:overflow-auto [&_ul]:list-disc">
          <Markdown
            skipHtml
            disallowedElements={["img"]}
            urlTransform={accountMarkdownUrl}
          >
            {value}
          </Markdown>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
      )}
    </Card>
  );
}
