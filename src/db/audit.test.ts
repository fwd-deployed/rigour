import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { POST as accept } from "@/app/api/invites/accept/route";
import { GET as audit } from "@/app/api/settings/audit/route";
import { POST as invite } from "@/app/api/settings/team/invites/route";
import { DELETE as revokeInvite } from "@/app/api/settings/team/invites/[id]/route";
import {
  DELETE as remove,
  PATCH as role,
} from "@/app/api/settings/team/members/[userId]/route";
import { POST as createToken } from "@/app/api/settings/tokens/route";
import { DELETE as revokeToken } from "@/app/api/settings/tokens/[id]/route";
import { POST as connectSlack } from "@/app/api/slack/connection/route";
import { DELETE as disconnectSlack } from "@/app/api/slack/connection/[id]/route";
import { putSettings } from "@/lib/ai/handlers";
import { listAuditEvents, recordAuditEvent } from "@/lib/audit";
import { SESSION_COOKIE } from "@/lib/auth";
import { issuePasswordResetToken } from "@/lib/auth-store";
import { registerExtensions, resetExtensions } from "@/lib/extensions/registry";
import * as pools from "./index";
import * as schema from "./schema";
import { getDefaultWorkspaceId, withWorkspaceDb } from "./workspaces";

const mail = vi.hoisted(() => ({ sendWorkspaceInviteEmail: vi.fn() }));
vi.mock("@/lib/email", async (load) => ({
  ...(await load<typeof import("@/lib/email")>()),
  ...mail,
}));
vi.mock("@/lib/slack-api", async (load) => ({
  ...(await load<typeof import("@/lib/slack-api")>()),
  slackApi: async () => ({ team_id: "audit-test-team" }),
}));

const connectionString =
  process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;

it("passes events to a registered audit sink without writing to core storage", async () => {
  const record = vi.fn(async () => {});
  registerExtensions({ audit: { record } });
  try {
    const event = {
      action: "token.created",
      workspaceId: randomUUID(),
      target: randomUUID(),
    };
    await recordAuditEvent(event);
    expect(record).toHaveBeenCalledExactlyOnceWith(event);
  } finally {
    resetExtensions();
  }
});

it("logs audit sink errors without rejecting the action", async () => {
  const record = vi.fn().mockRejectedValue(new Error("sink unavailable"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  registerExtensions({ audit: { record } });
  try {
    const event = { action: "token.created" };
    await expect(recordAuditEvent(event)).resolves.toBeUndefined();
    expect(record).toHaveBeenCalledExactlyOnceWith(event);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      "Audit sink failed to record event:",
      event.action,
    );
  } finally {
    error.mockRestore();
    resetExtensions();
  }
});

describe.skipIf(!connectionString)("workspace audit log", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;
  let other: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(pools, "getDb").mockReturnValue(db);
    vi.spyOn(pools, "getSystemDb").mockReturnValue(db);
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "self_hosted");
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    workspaceId = await getDefaultWorkspaceId();
    [{ id: other }] = await db
      .insert(schema.workspaces)
      .values({ name: "Other", slug: "other" })
      .returning();
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("enforces workspace isolation, rejects direct mutations, and honors FK cleanup", async () => {
    expect(await listAuditEvents(other)).toEqual([]);
    const [{ id: actorId }] = await db
      .insert(schema.users)
      .values({
        email: "audit-actor@example.test",
        name: "Actor",
        passwordHash: "!",
      })
      .returning();
    await recordAuditEvent({
      action: "test.append",
      workspaceId: other,
      actorId,
    });
    expect(await listAuditEvents(workspaceId)).toEqual([]);
    expect(await listAuditEvents(other)).toMatchObject([
      { action: "test.append", actorId },
    ]);
    await expect(
      withWorkspaceDb(workspaceId, (tx) =>
        tx.execute(
          sql`INSERT INTO audit_logs (workspace_id, action) VALUES (${other}, 'cross-workspace')`,
        ),
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
    for (const command of [
      sql`UPDATE audit_logs SET action = 'changed'`,
      sql`DELETE FROM audit_logs`,
    ]) {
      await expect(
        withWorkspaceDb(other, (tx) => tx.execute(command)),
      ).rejects.toMatchObject({
        cause: { message: expect.stringContaining("permission denied") },
      });
      await expect(db.execute(command)).rejects.toMatchObject({
        cause: { message: "audit_logs is append-only" },
      });
    }
    await db.delete(schema.users).where(eq(schema.users.id, actorId));
    expect(await listAuditEvents(other)).toMatchObject([{ actorId: null }]);
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, other));
    expect(await listAuditEvents(other)).toEqual([]);
  });

  it("records sensitive actions with safe metadata and exposes logs only to admins", async () => {
    let cookie = "";
    const request = (method: string, body?: object, session = cookie) =>
      new NextRequest("http://localhost/api/test", {
        method,
        headers: { "content-type": "application/json", cookie: session },
        body: body && JSON.stringify(body),
      });
    const credentials = {
      email: "audit-owner@example.test",
      name: "Owner",
      password: "example passphrase",
    };
    const first = await signup(request("POST", credentials));
    expect(first.status).toBe(201);
    cookie = `${SESSION_COOKIE}=${first.cookies.get(SESSION_COOKIE)?.value}`;
    expect((await logout(request("POST"))).status).toBe(204);
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(
        (
          await login(
            request("POST", { ...credentials, password: "incorrect" }),
          )
        ).status,
      ).toBe(401);
      expect(JSON.parse(output.mock.calls[0][0])).toMatchObject({
        type: "audit",
        action: "auth.login_failed",
      });
    } finally {
      output.mockRestore();
    }
    const signedIn = await login(request("POST", credentials));
    expect(signedIn.status).toBe(200);
    cookie = `${SESSION_COOKIE}=${signedIn.cookies.get(SESSION_COOKIE)?.value}`;
    const created = await invite(
      request("POST", { email: "join@example.test", role: "viewer" }),
    );
    expect(created.status).toBe(201);
    const sent = mail.sendWorkspaceInviteEmail.mock.calls.at(-1)![0];
    const accepted = await accept(
      request("POST", {
        name: "Joiner",
        password: credentials.password,
        token: new URL(sent.inviteUrl).searchParams.get("token"),
      }),
    );
    expect(accepted.status).toBe(200);
    const joinerCookie = `${SESSION_COOKIE}=${accepted.cookies.get(SESSION_COOKIE)?.value}`;
    expect((await audit(request("GET", undefined, joinerCookie))).status).toBe(
      403,
    );
    const [joiner] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "join@example.test"));
    const member = { params: Promise.resolve({ userId: joiner.id }) };
    expect(
      (await role(request("PATCH", { role: "member" }), member)).status,
    ).toBe(200);
    expect((await remove(request("DELETE"), member)).status).toBe(200);
    const pending = await invite(
      request("POST", { email: "revoke@example.test", role: "viewer" }),
    );
    const inviteId = (await pending.json()).invite.id;
    expect(
      (
        await revokeInvite(request("DELETE"), {
          params: Promise.resolve({ id: inviteId }),
        })
      ).status,
    ).toBe(200);
    const newToken = await createToken(
      request("POST", { name: "test", scopes: ["read"] }),
    );
    expect(newToken.status).toBe(201);
    const apiToken = await newToken.json();
    expect(
      (
        await revokeToken(request("DELETE", {}), {
          params: Promise.resolve({ id: apiToken.id }),
        })
      ).status,
    ).toBe(200);
    expect((await putSettings(request("PUT", {}), () => {})).status).toBe(200);
    const slackToken = "xoxb-example-token-for-test";
    expect(
      (await connectSlack(request("POST", { token: slackToken }))).status,
    ).toBe(201);
    const [connection] = await withWorkspaceDb(workspaceId, (tx) =>
      tx.select().from(schema.integrationConnections),
    );
    expect(
      (
        await disconnectSlack(request("DELETE"), {
          params: Promise.resolve({ id: connection.id }),
        })
      ).status,
    ).toBe(204);
    const logged = await audit(request("GET"));
    expect(logged.status).toBe(200);
    expect(logged.headers.get("Cache-Control")).toBe("no-store");
    const reset = await issuePasswordResetToken(credentials.email);
    expect(
      (
        await resetPassword(
          request("POST", {
            token: reset!.token,
            password: credentials.password,
          }),
        )
      ).status,
    ).toBe(200);
    const events = await listAuditEvents(workspaceId);
    expect(events.map(({ action }) => action).sort()).toEqual([
      "ai_settings.updated",
      "auth.login",
      "auth.logout",
      "auth.password_reset",
      "auth.signup",
      "integration.connected",
      "integration.disconnected",
      "team.invite_accepted",
      "team.invite_created",
      "team.invite_created",
      "team.invite_revoked",
      "team.member_removed",
      "team.member_role_updated",
      "token.created",
      "token.revoked",
    ]);
    for (const secret of [
      credentials.password,
      slackToken,
      reset!.token,
      apiToken.token,
      credentials.email,
    ]) {
      expect(JSON.stringify(events)).not.toContain(secret);
    }
    expect((await audit(request("GET", undefined, ""))).status).toBe(401);
  }, 15000);
});
