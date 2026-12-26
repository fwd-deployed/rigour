import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { getSessionSecret } from "@/lib/auth";
import { signupAvailable } from "@/lib/auth-store";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in · Rigour" };

export default async function Login() {
  if (await currentUser()) redirect("/");
  const signupOpen =
    Boolean(getSessionSecret()) && (await signupAvailable().catch(() => false));
  return <AuthScreen mode="login" signupOpen={signupOpen} />;
}
