import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { signupAvailable } from "@/lib/auth-store";
import { isHostedMode } from "@/lib/deployment-mode";
import { googleSignInMessage } from "@/lib/google-auth-errors";
import { googleSignInConfig } from "@/lib/google-oidc";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in · Rigour" };

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  if (await currentUser()) redirect("/");
  const signupOpen = await signupAvailable().catch(() => false);
  const google = !!(await googleSignInConfig());
  const { error } = await searchParams;
  return (
    <AuthScreen
      hosted={isHostedMode()}
      mode="login"
      signupOpen={signupOpen}
      google={google}
      error={googleSignInMessage(error)}
    />
  );
}
