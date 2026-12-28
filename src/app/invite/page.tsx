import type { Metadata } from "next";
import Link from "next/link";
import { AuthScreen } from "@/components/auth-screen";
import { InviteAcceptForm } from "@/components/invite-accept-form";
import { getWorkspaceInviteByToken } from "@/lib/team-store";

export const metadata: Metadata = {
  title: "Workspace invitation · Rigour",
  referrer: "no-referrer",
};

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const invite =
    typeof token === "string" ? await getWorkspaceInviteByToken(token) : null;
  return (
    <AuthScreen mode="invite">
      {invite && typeof token === "string" ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">
            You were invited to <strong>{invite.workspaceName}</strong> as a{" "}
            <strong>{invite.role}</strong>. This invitation is for{" "}
            {invite.email}.
          </p>
          <InviteAcceptForm token={token} existingUser={invite.existingUser} />
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          This invitation is invalid or has expired. Ask a workspace admin for a
          new link.
        </p>
      )}
      <Link
        href="/login"
        className="mt-5 inline-block text-sm font-semibold text-link underline underline-offset-4"
      >
        Go to sign in
      </Link>
    </AuthScreen>
  );
}
