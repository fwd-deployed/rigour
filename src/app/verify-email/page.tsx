import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { VerifyEmailForm } from "@/components/verify-email-form";

export const metadata: Metadata = {
  title: "Verify email · Rigour",
  referrer: "no-referrer",
};

export default async function VerifyEmail({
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
          Verify your email
        </h1>
        <VerifyEmailForm token={typeof token === "string" ? token : ""} />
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
