import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Check,
  CircleHelp,
  ContactRound,
  FolderGit2,
  Layers3,
  Route,
} from "lucide-react";
import Link from "next/link";
import { BrandMark } from "@/components/brand";
import { SystemStatus } from "@/components/system-status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const repo = "https://github.com/fwd-deployed/rigour";
const entities = [
  {
    name: "Accounts",
    icon: Building2,
    description: "Customer organizations and the context that guides the work.",
  },
  {
    name: "Deployments",
    icon: Layers3,
    description: "Implementation work, from pilot through production.",
  },
  {
    name: "Contacts",
    icon: ContactRound,
    description: "Champions, stakeholders, and technical counterparts.",
  },
  {
    name: "Asks",
    icon: CircleHelp,
    description:
      "Delivery tasks, blockers, and product feedback that need an owner.",
  },
  {
    name: "Activities",
    icon: BookOpen,
    description: "Field notes, decisions, and follow-ups over time.",
  },
];

const milestones = [
  {
    title: "Foundation",
    detail: "PR 1 · Project scaffold & local development",
    complete: true,
  },
  {
    title: "Core Objects (CRUD)",
    detail: "Manage accounts, contacts, and deployments",
  },
  {
    title: "Daily FDE Workflows",
    detail: "Track asks and follow-ups, triage work, and quick-add records",
  },
  {
    title: "Feedback Loop & v1 Polish",
    detail: "Export status and feedback, and prepare the v1 release",
  },
];

export default function Home() {
  return (
    <>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-xl font-bold tracking-tight"
          >
            <BrandMark className="text-primary" /> Rigour
          </Link>
          <a
            href={repo}
            className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium hover:bg-secondary"
          >
            <FolderGit2 aria-hidden="true" className="size-4" /> Source code{" "}
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 pt-7 pb-12 sm:px-8 sm:pt-9">
        <section
          aria-labelledby="title"
          className="hero relative isolate overflow-hidden rounded-2xl border border-border px-6 py-8 sm:px-10 sm:py-10"
        >
          <div
            className="hero-grid pointer-events-none absolute inset-y-0 right-0 -z-10 w-[50%]"
            aria-hidden="true"
          />
          <Badge
            variant="secondary"
            className="border-[#e6d4c4] bg-[#fbf4ea] text-[#724327]"
          >
            <span className="size-1.5 rounded-full bg-current" /> FOUNDATION
            PREVIEW
          </Badge>
          <h1
            id="title"
            className="mt-4 max-w-2xl font-serif text-4xl leading-[1.08] tracking-tight sm:text-5xl lg:text-[3.5rem]"
          >
            Open-source CRM for
            <br className="hidden sm:inline" /> Forward Deployed Engineers
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
            Rigour brings customer context and deployment work into one internal
            workspace. This preview shows the foundation. CRM workflows come in
            later releases.
          </p>
        </section>
        <SystemStatus />
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
          <section aria-labelledby="entities-title">
            <h2
              id="entities-title"
              className="text-lg font-semibold tracking-tight"
            >
              Core v1 entities
            </h2>
            <p className="mt-1 mb-3 text-sm text-muted-foreground">
              The records the workspace will be built around.
            </p>
            <Card>
              <ul className="divide-y divide-border">
                {entities.map(({ name, icon: Icon, description }) => (
                  <li
                    key={name}
                    className="flex items-center gap-3 px-4 py-2.5"
                  >
                    <span className="rounded-md bg-secondary p-2 text-primary">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold">{name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {description}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
          <section aria-labelledby="roadmap-title">
            <h2
              id="roadmap-title"
              className="text-lg font-semibold tracking-tight"
            >
              Release roadmap
            </h2>
            <p className="mt-1 mb-3 text-sm text-muted-foreground">
              Four milestones from scaffold to first release.
            </p>
            <Card>
              <ol className="divide-y divide-border">
                {milestones.map(({ title, detail, complete }, index) => (
                  <li key={title} className="flex items-start gap-3 px-4 py-3">
                    <span
                      aria-hidden="true"
                      className={
                        complete
                          ? "rounded-md bg-[#e9f7ef] p-2 text-[#206a47]"
                          : "rounded-md bg-secondary p-2 text-muted-foreground"
                      }
                    >
                      {complete ? (
                        <Check className="size-4" />
                      ) : (
                        <Route className="size-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold">
                        <span className="text-muted-foreground">
                          Milestone {index}
                        </span>{" "}
                        · {title}
                      </h3>
                      <p className="text-sm text-muted-foreground">{detail}</p>
                    </div>
                    <Badge variant={complete ? "success" : "outline"}>
                      {complete ? "PR 1 complete" : "Planned"}
                    </Badge>
                  </li>
                ))}
              </ol>
            </Card>
          </section>
        </div>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-sm text-muted-foreground sm:px-8">
          <span>Rigour · An open-source project for field engineers</span>
          <a
            className="underline underline-offset-4 hover:text-foreground"
            href="/api/health"
          >
            Health endpoint ↗
          </a>
        </div>
      </footer>
    </>
  );
}
