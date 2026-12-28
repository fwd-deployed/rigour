"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import type { WorkspaceRole } from "@/lib/auth-store";
import type { listWorkspaceTeam } from "@/lib/team-store";
import { Badge } from "./ui/badge";

const roles: WorkspaceRole[] = ["viewer", "member", "admin", "owner"];
const inputClass =
  "min-h-10 rounded-md border border-input bg-card px-3 text-sm";
const buttonClass =
  "min-h-10 rounded-md border border-input px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-60";
const api = "/api/settings/team";

export function TeamSettings({
  team,
  role,
  userId,
}: {
  team: Awaited<ReturnType<typeof listWorkspaceTeam>>;
  role: WorkspaceRole;
  userId: string;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const canManage = role === "owner" || role === "admin";
  const availableRoles =
    role === "owner" ? roles : roles.filter((role) => role !== "owner");
  const working = sending || refreshing;

  async function change(
    path: string,
    method: string,
    message: string,
    data?: object,
  ) {
    setSending(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`${api}${path}`, {
        method,
        ...(data && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
      });
      startTransition(() => router.refresh());
      if (response.ok) {
        setMessage(message);
        return true;
      }
      const result = (await response.json()) as { error?: string };
      setError(result.error ?? "Could not update this team. Try again.");
    } catch {
      setError("Could not reach the workspace. Try again.");
    } finally {
      setSending(false);
    }
    return false;
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (
      await change(
        "/invites",
        "POST",
        "Invitation sent.",
        Object.fromEntries(new FormData(form)),
      )
    )
      form.reset();
  }

  return (
    <div className="mt-6 max-w-4xl space-y-6">
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {canManage && (
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="font-display text-lg font-semibold">
            Invite a teammate
          </h2>
          <form
            method="post"
            onSubmit={invite}
            className="mt-3 flex flex-wrap items-end gap-3"
          >
            <label className="min-w-0 flex-1 basis-44 text-sm font-medium">
              Email
              <input
                type="email"
                autoComplete="email"
                name="email"
                required
                maxLength={254}
                className={`${inputClass} mt-1 block w-full`}
              />
            </label>
            <label className="text-sm font-medium">
              Role
              <select
                name="role"
                defaultValue="member"
                className={`${inputClass} mt-1 block capitalize`}
              >
                {availableRoles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={working}
              className="min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              Send invite
            </button>
          </form>
        </section>
      )}
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold">Members</h2>
        <ul className="mt-2 divide-y divide-border">
          {team.members.map((member) => (
            <li
              key={member.userId}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
                <p className="text-sm font-semibold">
                  {member.name}
                  {member.userId === userId && " (you)"}
                </p>
                <p className="text-sm text-muted-foreground">{member.email}</p>
              </div>
              <Badge variant="secondary" className="capitalize">
                {member.role}
              </Badge>
              {canManage && (role === "owner" || member.role !== "owner") && (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label={`Role for ${member.name}`}
                    className={`${inputClass} capitalize`}
                    value={member.role}
                    disabled={working}
                    onChange={(event) =>
                      void change(
                        `/members/${member.userId}`,
                        "PATCH",
                        "Role updated.",
                        { role: event.target.value },
                      )
                    }
                  >
                    {availableRoles.map((role) => (
                      <option key={role}>{role}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={buttonClass}
                    aria-label={`Remove member ${member.name}`}
                    disabled={working}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove ${member.name} from this workspace?`,
                        )
                      )
                        void change(
                          `/members/${member.userId}`,
                          "DELETE",
                          "Member removed.",
                        );
                    }}
                  >
                    Remove member
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {canManage && (
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="font-display text-lg font-semibold">
            Pending invitations
          </h2>
          {team.invites.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              No pending invitations.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {team.invites.map((invite) => (
                <li
                  key={invite.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
                    <p className="text-sm font-semibold">{invite.email}</p>
                    <p className="text-sm text-muted-foreground">
                      {invite.invitedByName
                        ? `Invited by ${invite.invitedByName} · `
                        : ""}
                      Expires{" "}
                      {new Date(invite.expiresAt).toISOString().slice(0, 10)}
                    </p>
                  </div>
                  <Badge variant="secondary" className="capitalize">
                    {invite.role}
                  </Badge>
                  <button
                    type="button"
                    aria-label={`Revoke invitation for ${invite.email}`}
                    className={buttonClass}
                    disabled={working}
                    onClick={() =>
                      void change(
                        `/invites/${invite.id}`,
                        "DELETE",
                        "Invitation revoked.",
                      )
                    }
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
