import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { ForgotPasswordForm } from "@/components/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password · Rigour" };

export default function ForgotPassword() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-5 p-5">
      <BrandLogo />
      <section className="frame rounded-xl border bg-card p-6">
        <h1 className="font-display text-4xl font-semibold">
          Forgot password?
        </h1>
        <p className="mt-4 text-sm">
          Enter your work email to request a password reset link.
        </p>
        <ForgotPasswordForm />
        <Link
          className="mt-5 inline-block text-sm font-semibold text-link underline underline-offset-4"
          href="/login"
        >
          Go to sign in
        </Link>
      </section>
    </main>
  );
}
