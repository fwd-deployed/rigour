import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { ResetPasswordForm } from "@/components/reset-password-form";

export const metadata: Metadata = {
  title: "Reset password · Rigour",
  referrer: "no-referrer",
};

export default async function ResetPassword({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-5 p-5">
      <BrandLogo />
      <section className="frame rounded-xl border bg-card p-6">
        <h1 className="font-display text-4xl font-semibold">
          Reset your password
        </h1>
        <ResetPasswordForm token={typeof token === "string" ? token : ""} />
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
