import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AccountsIcon, UseCasesIcon, ProductFeedbackIcon } from "./icons";
import { BrandLogo } from "./brand";
import { AuthForm } from "./auth-form";

const focus = [
  {
    icon: AccountsIcon,
    title: "Accounts",
    detail: "Know the people, context, and commitments behind the work.",
  },
  {
    icon: UseCasesIcon,
    title: "Use Cases",
    detail: "See where implementations stand and what comes next.",
  },
  {
    icon: ProductFeedbackIcon,
    title: "Product Feedback",
    detail: "Bring patterns from the field back to the product team.",
  },
];

type AuthScreenProps =
  | {
      hosted: boolean;
      mode: "login" | "signup";
      signupOpen: boolean;
      google: boolean;
      desktop?: boolean;
      error?: string;
    }
  | { mode: "invite"; children: ReactNode };

export function AuthScreen(props: AuthScreenProps) {
  const signup = props.mode === "signup";
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col p-5 sm:p-8">
      <header className="mb-5 flex items-center justify-between gap-3">
        <BrandLogo />
      </header>
      <div className="grid flex-1 overflow-hidden frame rounded-xl border bg-card md:grid-cols-[1fr_1.15fr]">
        <div className="flex items-center justify-center px-6 py-12 sm:px-10">
          <section aria-labelledby="auth-title" className="w-full max-w-sm">
            <h1
              id="auth-title"
              className="font-display text-4xl font-semibold sm:text-5xl"
            >
              {props.mode === "invite"
                ? "Join a Rigour Workspace"
                : signup
                  ? props.hosted
                    ? "Create a Rigour Workspace"
                    : "Set Up Rigour"
                  : "Sign In to Rigour"}
            </h1>
            {props.mode === "invite" ? (
              props.children
            ) : (
              <>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {signup
                    ? props.hosted
                      ? "Create a workspace and verify your email to get started."
                      : "Create the first sign-in account for this workspace."
                    : props.desktop
                      ? "Sign in to connect Rigour Live to your workspace."
                      : "Sign in to your Forward Deployed Engineering workspace."}
                </p>
                {props.error && (
                  <p role="alert" className="mt-4 text-sm text-destructive">
                    {props.error}
                  </p>
                )}
                {(!signup || props.signupOpen) && (
                  <>
                    <AuthForm
                      hosted={props.hosted}
                      mode={props.mode}
                      desktop={props.desktop}
                    />
                    {props.google && (
                      <a
                        href="/api/auth/google/start"
                        className="mt-3 flex min-h-11 w-full items-center justify-center rounded-lg border border-input bg-card px-4 text-sm font-semibold shadow-xs hover:bg-muted"
                      >
                        Continue with Google
                      </a>
                    )}
                  </>
                )}
                {signup && !props.signupOpen && (
                  <p className="mt-5 rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
                    Signup is closed or the workspace database is unavailable.
                  </p>
                )}
                <div className="mt-6 border-t border-border pt-5 text-sm text-muted-foreground">
                  {signup ? (
                    <>
                      Already have an account?{" "}
                      <Link
                        className="font-semibold text-link underline underline-offset-4"
                        href="/login"
                      >
                        Sign in
                      </Link>
                    </>
                  ) : props.signupOpen ? (
                    <>
                      {props.hosted ? "New to Rigour?" : "Setting up Rigour?"}{" "}
                      <Link
                        className="font-semibold text-link underline underline-offset-4"
                        href="/signup"
                      >
                        {props.hosted
                          ? "Create a workspace"
                          : "Create the first account"}
                      </Link>
                    </>
                  ) : (
                    "Workspace signup is only available during initial setup."
                  )}
                </div>
              </>
            )}
          </section>
        </div>
        <aside
          className={cn(
            "hero relative isolate hidden flex-col justify-center overflow-hidden border-s border-border p-8 md:flex lg:p-14",
            !signup && "items-center",
          )}
        >
          <div
            className="hero-grid pointer-events-none absolute inset-0 -z-10"
            aria-hidden="true"
          />
          <p className="w-full max-w-md font-display text-4xl leading-[1.06] font-semibold lg:text-5xl">
            Customer context and use cases in one place.
          </p>
          <ul className="mt-8 w-full max-w-md space-y-3">
            {focus.map(({ icon: Icon, title, detail }) => (
              <li
                key={title}
                className="flex items-start gap-3 rounded-xl border border-border bg-card/75 p-3.5"
              >
                <span className="rounded-md bg-secondary p-2 text-link">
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
        Rigour is an open-source CRM for field engineering
      </footer>
    </main>
  );
}
