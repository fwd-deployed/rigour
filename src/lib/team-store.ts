import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import {
  apiTokens,
  sessions,
  users,
  workspaceInvites,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import {
  createOpaqueToken,
  DISABLED_PASSWORD_HASH,
  hashOpaqueToken,
  isOpaqueToken,
} from "./auth";
import {
  insertSession,
  revokeUserSessions,
  type WorkspaceRole,
} from "./auth-store";
import { isHostedMode } from "./deployment-mode";
import type { Decision } from "./extensions/registry";
import { hasWorkspaceRole } from "./rbac";

function database() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

type TeamTx = Parameters<
  Parameters<ReturnType<typeof database>["transaction"]>[0]
>[0];

const now = sql`now()`;
const inviteFields = {
  id: workspaceInvites.id,
  email: workspaceInvites.email,
  role: workspaceInvites.role,
  expiresAt: workspaceInvites.expiresAt,
  createdAt: workspaceInvites.createdAt,
};
const userFields = { id: users.id, name: users.name, email: users.email };
const pending = () =>
  and(
    isNull(workspaceInvites.acceptedAt),
    isNull(workspaceInvites.revokedAt),
    gt(workspaceInvites.expiresAt, sql`clock_timestamp()`),
  );

function lockWorkspace(tx: TeamTx, workspaceId: string) {
  return tx
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("no key update");
}

export async function listWorkspaceTeam(
  workspaceId: string,
  includeInvites: boolean,
) {
  const db = database();
  const [members, invites] = await Promise.all([
    db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: workspaceMembers.role,
        createdAt: workspaceMembers.createdAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(users.name), asc(users.email)),
    includeInvites
      ? db
          .select({ ...inviteFields, invitedByName: users.name })
          .from(workspaceInvites)
          .leftJoin(users, eq(users.id, workspaceInvites.invitedByUserId))
          .where(and(eq(workspaceInvites.workspaceId, workspaceId), pending()))
          .orderBy(asc(workspaceInvites.createdAt), asc(workspaceInvites.id))
      : [],
  ]);
  return { members, invites };
}

export async function createWorkspaceInvite(input: {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  invitedByUserId: string;
}) {
  const { workspaceId, role, invitedByUserId } = input;
  const email = input.email.trim().toLowerCase();
  return database().transaction(async (tx) => {
    const [workspace] = await lockWorkspace(tx, workspaceId);
    if (!workspace) throw new Error("Workspace unavailable");
    const [member] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.email, email),
        ),
      );
    if (member) return { status: "already_member" } as const;

    await tx
      .update(workspaceInvites)
      .set({ revokedAt: now })
      .where(
        and(
          eq(workspaceInvites.workspaceId, workspaceId),
          eq(workspaceInvites.email, email),
          pending(),
        ),
      );
    const token = createOpaqueToken();
    const [invite] = await tx
      .insert(workspaceInvites)
      .values({
        workspaceId,
        email,
        role,
        invitedByUserId,
        tokenHash: hashOpaqueToken(token),
        expiresAt: sql`now() + interval '7 days'`,
      })
      .returning(inviteFields);
    return {
      status: "created",
      invite,
      token,
      workspaceName: workspace.name,
    } as const;
  });
}

export async function revokeWorkspaceInvite(
  workspaceId: string,
  inviteId: string,
) {
  const [revoked] = await database()
    .update(workspaceInvites)
    .set({ revokedAt: now })
    .where(
      and(
        eq(workspaceInvites.workspaceId, workspaceId),
        eq(workspaceInvites.id, inviteId),
        pending(),
      ),
    )
    .returning({ id: workspaceInvites.id });
  return !!revoked;
}

export async function getWorkspaceInviteByToken(token: string) {
  if (!isOpaqueToken(token)) return null;
  const [invite] = await database()
    .select({
      workspaceName: workspaces.name,
      email: workspaceInvites.email,
      role: workspaceInvites.role,
      expiresAt: workspaceInvites.expiresAt,
      existingUser: sql<boolean>`${users.emailVerifiedAt} is not null`,
    })
    .from(workspaceInvites)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvites.workspaceId))
    .leftJoin(users, eq(users.email, workspaceInvites.email))
    .where(
      and(
        eq(workspaceInvites.tokenHash, hashOpaqueToken(token)),
        pending(),
        isHostedMode() ? undefined : eq(workspaces.slug, "default"),
      ),
    );
  return invite ?? null;
}

export async function acceptWorkspaceInvite(
  input: {
    token: string;
    name?: string;
    passwordHash?: string;
  },
  checkSeatLimit?: (workspaceId: string) => Promise<Decision>,
) {
  if (!isOpaqueToken(input.token)) return { status: "invalid" } as const;
  const tokenHash = hashOpaqueToken(input.token);
  return database().transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .innerJoin(
        workspaceInvites,
        eq(workspaceInvites.workspaceId, workspaces.id),
      )
      .where(
        and(
          eq(workspaceInvites.tokenHash, tokenHash),
          pending(),
          isHostedMode() ? undefined : eq(workspaces.slug, "default"),
        ),
      )
      .for("no key update", { of: workspaces });
    if (!workspace) return { status: "invalid" } as const;
    const workspaceId = workspace.id;
    const [invite] = await tx
      .select(inviteFields)
      .from(workspaceInvites)
      .where(and(eq(workspaceInvites.tokenHash, tokenHash), pending()))
      .for("update");
    if (!invite) return { status: "invalid" } as const;

    const findUser = () =>
      tx
        .select({
          ...userFields,
          passwordHash: users.passwordHash,
          emailVerifiedAt: users.emailVerifiedAt,
        })
        .from(users)
        .where(eq(users.email, invite.email))
        .for("no key update");
    let [existing] = await findUser();
    if (existing?.passwordHash === DISABLED_PASSWORD_HASH)
      return { status: "invalid" } as const;
    if (!existing?.emailVerifiedAt && (!input.name || !input.passwordHash))
      return { status: "needs_account" } as const;

    const [member] = existing
      ? await tx
          .select({ id: workspaceMembers.id })
          .from(workspaceMembers)
          .where(
            and(
              eq(workspaceMembers.workspaceId, workspaceId),
              eq(workspaceMembers.userId, existing.id),
            ),
          )
      : [];
    if (!member && checkSeatLimit) {
      const decision = await checkSeatLimit(workspaceId);
      if (!decision.allowed)
        return { status: "seat_limit", reason: decision.reason } as const;
    }

    let user: { id: string; email: string; name: string } | undefined;
    if (!existing && input.name && input.passwordHash) {
      const [created] = await tx
        .insert(users)
        .values({
          email: invite.email,
          name: input.name,
          passwordHash: input.passwordHash,
          emailVerifiedAt: now,
        })
        .onConflictDoNothing({ target: users.email })
        .returning(userFields);
      if (created) user = created;
      else [existing] = await findUser();
    }
    if (existing) {
      if (existing.passwordHash === DISABLED_PASSWORD_HASH)
        return { status: "invalid" } as const;
      if (existing.emailVerifiedAt) {
        user = existing;
      } else {
        if (!input.name || !input.passwordHash)
          return { status: "needs_account" } as const;
        [user] = await tx
          .update(users)
          .set({
            name: input.name,
            passwordHash: input.passwordHash,
            emailVerifiedAt: now,
            updatedAt: now,
          })
          .where(eq(users.id, existing.id))
          .returning(userFields);
        await revokeUserSessions(tx, existing.id);
      }
    }
    if (!user) return { status: "invalid" } as const;

    if (!member)
      await tx
        .insert(workspaceMembers)
        .values({ workspaceId, userId: user.id, role: invite.role })
        .onConflictDoNothing();
    await tx
      .update(workspaceInvites)
      .set({ acceptedAt: now })
      .where(eq(workspaceInvites.id, invite.id));
    const sessionToken = await insertSession(tx, user.id, workspaceId);
    return { status: "accepted", user, workspaceId, sessionToken } as const;
  });
}

type MemberTarget = {
  workspaceId: string;
  targetUserId: string;
  actorUserId: string;
};

async function changeMember(input: MemberTarget, newRole?: WorkspaceRole) {
  const { workspaceId, targetUserId, actorUserId } = input;
  return database().transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const [actor] = await tx
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, actorUserId),
        ),
      );
    if (!actor || !hasWorkspaceRole(actor.role, "admin")) return "forbidden";
    const target = and(
      eq(workspaceMembers.workspaceId, workspaceId),
      eq(workspaceMembers.userId, targetUserId),
    );
    const [member] = await tx
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(target);
    if (!member) return "not_found";
    if (
      actor.role !== "owner" &&
      (member.role === "owner" || newRole === "owner")
    )
      return "forbidden";
    if (member.role === "owner" && newRole !== "owner") {
      const owners = await tx
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.role, "owner"),
          ),
        )
        .limit(2);
      if (owners.length < 2) return "last_owner";
    }
    if (newRole) {
      await tx.update(workspaceMembers).set({ role: newRole }).where(target);
      return "updated";
    }
    await tx.delete(workspaceMembers).where(target);
    await tx
      .delete(apiTokens)
      .where(
        and(
          eq(apiTokens.workspaceId, workspaceId),
          eq(apiTokens.userId, targetUserId),
        ),
      );
    await tx
      .update(sessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(sessions.workspaceId, workspaceId),
          eq(sessions.userId, targetUserId),
          isNull(sessions.revokedAt),
        ),
      );
    return "removed";
  });
}

export function updateWorkspaceMemberRole(
  input: MemberTarget & { newRole: WorkspaceRole },
) {
  return changeMember(input, input.newRole);
}

export function removeWorkspaceMember(input: MemberTarget) {
  return changeMember(input);
}
