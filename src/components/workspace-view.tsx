import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import { Badge } from "./ui/badge";
import { Card } from "./ui/card";

export function WorkspaceHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <header>
      <p className="mb-2 text-xs font-semibold tracking-[.16em] text-primary uppercase">
        Workspace
      </p>
      <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
        {title}
      </h1>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
        {description}
      </p>
    </header>
  );
}

export function ComingSoon({
  title,
  description,
  milestone,
  icon: Icon,
  items,
}: {
  title: string;
  description: string;
  milestone: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  items: string[];
}) {
  return (
    <>
      <WorkspaceHeading title={title} description={description} />
      <Card className="mt-7 max-w-2xl p-6 sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <span className="rounded-lg bg-accent p-3 text-primary">
            <Icon aria-hidden className="size-6" />
          </span>
          <Badge variant="outline">{milestone}</Badge>
        </div>
        <h2 className="text-lg font-semibold">What will live here</h2>
        <ul className="mt-3 list-disc space-y-2 ps-5 text-sm text-muted-foreground">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4"
        >
          Back to Command Center <ArrowRight aria-hidden className="size-4" />
        </Link>
      </Card>
    </>
  );
}
