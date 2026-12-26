import Link from "next/link";
import Markdown from "react-markdown";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { accountMarkdownUrl } from "@/lib/accounts";
import { formatGoLive, goLiveHorizon } from "@/lib/deployments";

export function GoLiveDate({
  date,
  empty = "Not set",
  now = new Date(),
  showHorizon = false,
}: {
  date: string | null;
  empty?: string;
  now?: Date;
  showHorizon?: boolean;
}) {
  if (!date) return <>{empty}</>;
  const { text, overdue } = goLiveHorizon(date, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <time dateTime={date}>{formatGoLive(date)}</time>
      {overdue ? (
        <Badge variant="danger">{text}</Badge>
      ) : showHorizon ? (
        <span className="text-muted-foreground">{text}</span>
      ) : null}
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
