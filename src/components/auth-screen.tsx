import { Building2, Layers3, MessageSquare } from "lucide-react";
import Link from "next/link";
import { BrandMark } from "./brand";
import { AuthForm } from "./auth-form";
import { Badge } from "./ui/badge";

const focus = [
  {
    icon: Building2,
    title: "Accounts",
    detail: "Know the people, context, and commitments behind the work.",
  },
  {
    icon: Layers3,
    title: "Deployments",
    detail: "See where implementations stand and what comes next.",
  },
  {
    icon: MessageSquare,
    title: "Product Feedback",
    detail: "Bring patterns from the field back to the product team.",
  },
];

export function AuthScreen({
  mode,
  signupOpen,
}: {
  mode: "login" | "signup";
  signupOpen: boolean;
}) {
  const signup = mode === "signup";
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col p-5 sm:p-8">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <BrandMark className="text-primary" /> Rigour
        </div>
        <Badge variant="outline" className="bg-card">
          Internal workspace
        </Badge>
      </header>
      <div className="grid flex-1 overflow-hidden rounded-2xl border border-border bg-card shadow-xs md:grid-cols-[1fr_1.15fr]">
        <div className="flex items-center justify-center px-6 py-12 sm:px-10">
          <section aria-labelledby="auth-title" className="w-full max-w-sm">
            <p className="mb-3 text-xs font-semibold tracking-[.16em] text-primary uppercase">
              Workspace access
            </p>
            <h1
              id="auth-title"
              className="font-serif text-4xl tracking-tight sm:text-5xl"
            >
              {signup ? "Set up Rigour" : "Sign in to Rigour"}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {signup
                ? "Create the first sign-in account for this workspace."
                : "Sign in to your Forward Deployed Engineering workspace."}
            </p>
            {(!signup || signupOpen) && <AuthForm mode={mode} />}
            {signup && !signupOpen && (
              <p className="mt-5 rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
                Signup is closed or the workspace database is unavailable.
              </p>
            )}
            <div className="mt-6 border-t border-border pt-5 text-sm text-muted-foreground">
              {signup ? (
                <>
                  Already have an account?{" "}
                  <Link
                    className="font-semibold text-primary underline underline-offset-4"
                    href="/login"
                  >
                    Sign in
                  </Link>
                </>
              ) : signupOpen ? (
                <>
                  Setting up Rigour?{" "}
                  <Link
                    className="font-semibold text-primary underline underline-offset-4"
                    href="/signup"
                  >
                    Create the first account
                  </Link>
                </>
              ) : (
                "Workspace signup is only available during initial setup."
              )}
            </div>
          </section>
        </div>
        <aside className="hero relative isolate hidden flex-col justify-center overflow-hidden border-s border-border p-8 md:flex lg:p-14">
          <div
            className="hero-grid pointer-events-none absolute inset-0 -z-10"
            aria-hidden="true"
          />
          <p className="mb-4 text-xs font-semibold tracking-[.16em] text-primary uppercase">
            Built for Forward Deployed Engineers
          </p>
          <p className="max-w-md font-serif text-4xl leading-[1.06] tracking-tight lg:text-5xl">
            Customer context and deployment work in one place.
          </p>
          <ul className="mt-8 max-w-md space-y-3">
            {focus.map(({ icon: Icon, title, detail }) => (
              <li
                key={title}
                className="flex items-start gap-3 rounded-xl border border-border bg-card/75 p-3.5"
              >
                <span className="rounded-md bg-secondary p-2 text-primary">
                  <Icon aria-hidden className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
      <footer className="pt-4 text-xs text-muted-foreground">
        Rigour · Open-source CRM for field engineering
      </footer>
    </main>
  );
}
