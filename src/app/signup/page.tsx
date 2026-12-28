import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { signupAvailable } from "@/lib/auth-store";
import { isHostedMode } from "@/lib/deployment-mode";
import { googleSignInConfig } from "@/lib/google-oidc";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Workspace setup · Rigour" };

export default async function Signup() {
  if (await currentUser()) redirect("/");
  const signupOpen = await signupAvailable().catch(() => false);
  const google = !!(await googleSignInConfig());
  return (
    <AuthScreen
      hosted={isHostedMode()}
      mode="signup"
      signupOpen={signupOpen}
      google={google}
    />
  );
}
