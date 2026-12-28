import type { ComponentType, ReactNode, SVGProps } from "react";
import { Breadcrumb } from "./breadcrumb";
import { Badge } from "./ui/badge";
import { Card } from "./ui/card";

export function WorkspaceHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold wrap-anywhere">
          {title}
        </h1>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      {actions}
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
      <Breadcrumb
        parent={{ href: "/", label: "Command Center" }}
        current={title}
      />
      <div className="mt-3">
        <WorkspaceHeading title={title} description={description} />
      </div>
      <Card className="mt-7 max-w-2xl p-6 sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <span className="rounded-lg bg-accent p-3 text-link">
            <Icon aria-hidden className="size-6" />
          </span>
          <Badge variant="outline">{milestone}</Badge>
        </div>
        <h2 className="text-lg font-semibold">What Will Live Here</h2>
        <ul className="mt-3 list-disc space-y-2 ps-5 text-sm text-muted-foreground">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
