import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { hashOpaqueToken } from "@/lib/auth";
import { createHostedUser, insertSession } from "@/lib/auth-store";
import { authenticateToken, createApiToken } from "@/lib/mcp/tokens";
import { resolveSession } from "@/lib/session";
import {
  acceptWorkspaceInvite,
  createWorkspaceInvite,
  getWorkspaceInviteByToken,
  listWorkspaceTeam,
  removeWorkspaceMember,
  revokeWorkspaceInvite,
  updateWorkspaceMemberRole,
} from "@/lib/team-store";
import * as pools from "./index";
import * as schema from "./schema";
import { withWorkspaceDb } from "./workspaces";

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;

describe.skipIf(!connectionString)("database-backed teams", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const target = new URL(connectionString!);
    target.pathname = `/${database}`;
    pool = new Pool({ connectionString: target.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(pools, "getSystemDb").mockReturnValue(db);
    vi.spyOn(pools, "getDb").mockReturnValue(db);
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  const signup = async (name: string) =>
    (await createHostedUser(
      { name, email: `${name}@example.test`, passwordHash: "test-hash" },
      name,
    ))!;

  it("lists pending invites only when requested, replaces an earlier link and scopes revocation", async () => {
    const owner = await signup("inviter");
    const elsewhere = await signup("unrelated");
    const workspaceId = owner.workspace.id;
    const issue = (email: string) =>
      createWorkspaceInvite({
        workspaceId,
        email,
        role: "viewer",
        invitedByUserId: owner.user.id,
      });
    expect(await issue(owner.user.email)).toEqual({ status: "already_member" });
    const first = await issue("  Recruit@Example.Test ");
    const second = await issue("recruit@example.test");
    if (first.status !== "created" || second.status !== "created")
      throw new Error("Expected pending invitations");
    expect(await getWorkspaceInviteByToken(first.token)).toBeNull();
    expect(await getWorkspaceInviteByToken(second.token)).toMatchObject({
      email: "recruit@example.test",
      workspaceName: "inviter",
      role: "viewer",
      existingUser: false,
    });
    const [stored] = await db
      .select()
      .from(schema.workspaceInvites)
      .where(eq(schema.workspaceInvites.id, second.invite.id));
    expect(stored.tokenHash).toBe(hashOpaqueToken(second.token));
    expect(+stored.expiresAt - +stored.createdAt).toBe(7 * 86400 * 1000);
    expect(await listWorkspaceTeam(workspaceId, false)).toMatchObject({
      members: [{ userId: owner.user.id }],
      invites: [],
    });
    expect((await listWorkspaceTeam(workspaceId, true)).invites).toEqual([
      { ...second.invite, invitedByName: owner.user.name },
    ]);
    expect(
      await revokeWorkspaceInvite(elsewhere.workspace.id, second.invite.id),
    ).toBe(false);
    expect(await revokeWorkspaceInvite(workspaceId, second.invite.id)).toBe(
      true,
    );
    expect(await acceptWorkspaceInvite({ token: second.token })).toEqual({
      status: "invalid",
    });
    expect((await listWorkspaceTeam(workspaceId, true)).invites).toEqual([]);
  });

  it("accepts an invitation only once, checking available seats before inserting a member", async () => {
    const owner = await signup("team-owner");
    const workspaceId = owner.workspace.id;
    const result = await createWorkspaceInvite({
      workspaceId,
      email: "new@example.test",
      role: "member",
      invitedByUserId: owner.user.id,
    });
    if (result.status !== "created") throw new Error("Expected an invitation");
    const { token } = result;
    expect(await acceptWorkspaceInvite({ token })).toEqual({
      status: "needs_account",
    });
    const details = { token, name: "New teammate", passwordHash: "test-hash" };
    const blocked = vi.fn(async () => ({
      allowed: false as const,
      reason: "Workspace full",
    }));
    expect(await acceptWorkspaceInvite(details, blocked)).toEqual({
      status: "seat_limit",
      reason: "Workspace full",
    });
    expect(blocked).toHaveBeenCalledExactlyOnceWith(workspaceId);
    expect((await listWorkspaceTeam(workspaceId, true)).members).toHaveLength(
      1,
    );
    const results = await Promise.all([
      acceptWorkspaceInvite(details),
      acceptWorkspaceInvite(details),
    ]);
    const joined = results.find((value) => value.status === "accepted");
    expect(results.map((value) => value.status).sort()).toEqual([
      "accepted",
      "invalid",
    ]);
    expect(await resolveSession(joined?.sessionToken)).toMatchObject({
      workspaceId,
      role: "member",
      email: "new@example.test",
      emailVerifiedAt: expect.any(Date),
    });
    expect(await getWorkspaceInviteByToken(token)).toBeNull();
  });

  it("replaces unverified credentials and revokes old sessions before accepting", async () => {
    const owner = await signup("verified-inviter");
    const unverified = await signup("unverified-invitee");
    const workspaceId = owner.workspace.id;
    const previous = await insertSession(
      db,
      unverified.user.id,
      unverified.workspace.id,
    );
    const invite = await createWorkspaceInvite({
      workspaceId,
      email: unverified.user.email,
      role: "member",
      invitedByUserId: owner.user.id,
    });
    if (invite.status !== "created") throw new Error("Expected an invitation");
    expect(await getWorkspaceInviteByToken(invite.token)).toMatchObject({
      existingUser: false,
    });
    expect(await acceptWorkspaceInvite({ token: invite.token })).toEqual({
      status: "needs_account",
    });
    const joined = await acceptWorkspaceInvite({
      token: invite.token,
      name: "Verified invitee",
      passwordHash: "new-hash",
    });
    if (joined.status !== "accepted") throw new Error("Expected acceptance");
    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, unverified.user.id));
    expect(user).toMatchObject({
      name: "Verified invitee",
      passwordHash: "new-hash",
      emailVerifiedAt: expect.any(Date),
    });
    expect(await resolveSession(joined.sessionToken)).toMatchObject({
      id: user.id,
    });
    const [oldSession] = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.tokenHash, hashOpaqueToken(previous)));
    expect(oldSession.revokedAt).toBeInstanceOf(Date);
  });

  it("protects owners, expires old links and revokes removed members' sessions only in this workspace", async () => {
    const owner = await signup("owner");
    const other = await signup("second");
    await db
      .update(schema.users)
      .set({ emailVerifiedAt: new Date() })
      .where(eq(schema.users.id, other.user.id));
    const workspaceId = owner.workspace.id;
    const issue = () =>
      createWorkspaceInvite({
        workspaceId,
        email: other.user.email,
        role: "admin",
        invitedByUserId: owner.user.id,
      });
    const expired = await issue();
    if (expired.status !== "created") throw new Error("Expected an invitation");
    await db
      .update(schema.workspaceInvites)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.workspaceInvites.id, expired.invite.id));
    expect(await acceptWorkspaceInvite({ token: expired.token })).toEqual({
      status: "invalid",
    });
    const invite = await issue();
    if (invite.status !== "created") throw new Error("Expected an invitation");
    expect(await getWorkspaceInviteByToken(invite.token)).toMatchObject({
      existingUser: true,
    });
    const joined = await acceptWorkspaceInvite({ token: invite.token });
    if (joined.status !== "accepted") throw new Error("Expected acceptance");
    const otherToken = await insertSession(
      db,
      other.user.id,
      other.workspace.id,
    );
    expect(await resolveSession(otherToken)).toMatchObject({
      workspaceId: other.workspace.id,
    });

    const self = {
      workspaceId,
      actorUserId: owner.user.id,
      targetUserId: owner.user.id,
    } as const;
    const member = { ...self, targetUserId: other.user.id };
    expect(await removeWorkspaceMember(self)).toBe("last_owner");
    expect(
      await updateWorkspaceMemberRole({ ...self, newRole: "viewer" }),
    ).toBe("last_owner");
    expect(
      await removeWorkspaceMember({ ...self, actorUserId: other.user.id }),
    ).toBe("forbidden");
    expect(
      await updateWorkspaceMemberRole({
        ...member,
        actorUserId: other.user.id,
        newRole: "owner",
      }),
    ).toBe("forbidden");
    expect(
      await updateWorkspaceMemberRole({ ...member, newRole: "viewer" }),
    ).toBe("updated");
    expect(await resolveSession(joined.sessionToken)).toMatchObject({
      role: "viewer",
    });
    expect(
      await removeWorkspaceMember({ ...member, actorUserId: other.user.id }),
    ).toBe("forbidden");
    const localKey = await withWorkspaceDb(workspaceId, () =>
      createApiToken(other.user.id, "Local"),
    );
    const otherKey = await withWorkspaceDb(other.workspace.id, () =>
      createApiToken(other.user.id, "Other"),
    );
    expect(await removeWorkspaceMember(member)).toBe("removed");
    expect(await removeWorkspaceMember(member)).toBe("not_found");
    expect(await resolveSession(joined.sessionToken)).toBeNull();
    const [stored] = await db
      .select()
      .from(schema.sessions)
      .where(
        eq(schema.sessions.tokenHash, hashOpaqueToken(joined.sessionToken)),
      );
    expect(stored.revokedAt).toBeInstanceOf(Date);
    expect(await resolveSession(otherToken)).not.toBeNull();
    expect(
      await updateWorkspaceMemberRole({
        ...self,
        actorUserId: other.user.id,
        newRole: "admin",
      }),
    ).toBe("forbidden");
    const reinvite = await issue();
    if (reinvite.status !== "created") throw new Error("Expected a reinvite");
    expect(
      (await acceptWorkspaceInvite({ token: reinvite.token })).status,
    ).toBe("accepted");
    expect(
      await withWorkspaceDb(workspaceId, () =>
        authenticateToken(localKey.token),
      ),
    ).toBeUndefined();
    expect(
      await withWorkspaceDb(other.workspace.id, () =>
        authenticateToken(otherKey.token),
      ),
    ).toMatchObject({ userId: other.user.id });
  });
});
