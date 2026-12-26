import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import {
  AccountsIcon,
  DeploymentsIcon,
  ProductFeedbackIcon,
} from "@/components/icons";
import { SystemStatus } from "@/components/system-status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { WorkspaceHeading } from "@/components/workspace-view";

const views = [
  {
    href: "/accounts",
    icon: AccountsIcon,
    title: "Accounts",
    milestone: "Milestone 1",
    description: "Customer context, key contacts, and field activity.",
  },
  {
    href: "/deployments",
    icon: DeploymentsIcon,
    title: "Deployments",
    milestone: "Milestone 1",
    description:
      "Implementation stages, success criteria, and target go-lives.",
  },
  {
    href: "/feedback",
    icon: ProductFeedbackIcon,
    title: "Product Feedback",
    milestone: "Milestone 3",
    description:
      "Recurring asks from the field and cross-account product feedback.",
  },
];

export default function CommandCenter() {
  return (
    <>
      <WorkspaceHeading
        title="Command Center"
        description="Your workspace for customer context, deployment progress, and field feedback."
      />
      <Card className="hero relative isolate mt-6 overflow-hidden px-6 py-7 sm:px-8">
        <div
          className="hero-grid pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2"
          aria-hidden="true"
        />
        <Badge variant="secondary" className="border-border bg-card">
          FOUNDATION · MILESTONE 0
        </Badge>
        <h2 className="mt-3 max-w-lg font-display text-3xl font-semibold tracking-tight">
          Your workspace is ready.
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Workspace access is live. The triage dashboard for follow-ups,
          blockers, quiet accounts, and upcoming go-lives arrives in Milestone
          2.
        </p>
      </Card>
      <SystemStatus />
      <section aria-labelledby="views-title" className="mt-9">
        <h2
          id="views-title"
          className="mb-3 text-lg font-semibold tracking-tight"
        >
          Workspace views
        </h2>
        <div className="grid gap-3 lg:grid-cols-3">
          {views.map(({ href, icon: Icon, title, milestone, description }) => (
            <Link key={href} href={href} className="block rounded-xl">
              <Card className="h-full p-5 transition-colors hover:border-primary/40 hover:bg-muted">
                <div className="mb-3 flex justify-between gap-2">
                  <Icon aria-hidden className="size-5 text-primary" />
                  <ArrowUpRight
                    aria-hidden
                    className="size-4 text-muted-foreground"
                  />
                </div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 mb-3 text-sm text-muted-foreground">
                  {description}
                </p>
                <Badge variant="outline">{milestone}</Badge>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
