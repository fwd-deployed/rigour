import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession } from "@/lib/auth-store";
import { calendarScope } from "@/lib/calendar/google-oauth";
import {
  deleteCalendarConnection,
  deleteCalendarSync,
} from "@/lib/calendar/handlers";
import {
  finishCalendarOAuth,
  startCalendarOAuth,
} from "@/lib/calendar/oauth-handlers";
import { clearCalendarEvents, syncCalendar } from "@/lib/calendar/store";
import { registerExtensions, resetExtensions } from "@/lib/extensions/registry";
import { getConnectionTokens } from "@/lib/integration-store";
import { claimJob, finishJob } from "@/lib/job-store";
import { getValidAccessToken } from "@/lib/token-refresh";
import { POST as enqueueSync } from "@/app/api/settings/sync/route";
import { processNextJob } from "@/lib/job-worker";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;
const origin = "https://rigour.example.test";

describe.skipIf(!connectionString)(
  "Workspace-scoped Google Calendar OAuth",
  () => {
    const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
    let admin: Pool;
    let pool: Pool;
    let db: ReturnType<typeof drizzle<typeof schema>>;

    async function member(slug: string, role: "admin" | "member" = "admin") {
      const [{ id: workspaceId }] = await db
        .insert(schema.workspaces)
        .values({ slug, name: slug })
        .returning();
      const [{ id: userId }] = await db
        .insert(schema.users)
        .values({
          email: `admin@${slug}.example.test`,
          name: slug,
          passwordHash: "test-fixture",
          emailVerifiedAt: new Date(),
        })
        .returning();
      await db
        .insert(schema.workspaceMembers)
        .values({ workspaceId, userId, role });
      await db.insert(schema.accounts).values({
        workspaceId,
        name: slug,
        domain: `${slug}.customer.test`,
        tier: "Enterprise",
        fdeOwnerId: userId,
      });
      return {
        workspaceId,
        cookie: `${SESSION_COOKIE}=${await createSession(userId)}`,
      };
    }

    function request(path: string, cookie = "") {
      return new NextRequest(`${origin}${path}`, {
        headers: { cookie, "content-type": "application/json" },
      });
    }

    async function start(cookie: string) {
      const response = await startCalendarOAuth(
        request("/api/calendar/oauth/start", cookie),
      );
      const url = new URL(response.headers.get("location")!);
      return { response, url, state: url.searchParams.get("state")! };
    }

    function finish(cookie: string, state: string, code: string) {
      const query = new URLSearchParams({ state, code });
      return finishCalendarOAuth(
        request(
          `/api/calendar/oauth/callback?${query}`,
          `${cookie}; rigour_calendar_state=${state}`,
        ),
      );
    }

    async function connect(
      browser: Awaited<ReturnType<typeof member>>,
      code: string,
    ) {
      const { state } = await start(browser.cookie);
      expect(
        (await finish(browser.cookie, state, code)).headers.get("location"),
      ).toBe(`${origin}/integrations?calendar=connected`);
      const [connection] = await db
        .select()
        .from(schema.integrationConnections)
        .where(
          eq(schema.integrationConnections.workspaceId, browser.workspaceId),
        );
      return connection;
    }

    beforeAll(async () => {
      admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
      await admin.query(`CREATE DATABASE "${database}"`);
      const url = new URL(connectionString!);
      url.pathname = `/${database}`;
      pool = new Pool({ connectionString: url.href });
      db = drizzle(pool, { schema });
      await migrate(db, { migrationsFolder: "drizzle" });
      vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
      vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    }, 15000);

    afterEach(() => {
      resetExtensions();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    afterAll(async () => {
      vi.restoreAllMocks();
      await pool?.end();
      await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
      await admin?.end();
    });

    function configure() {
      vi.stubEnv("APP_URL", origin);
      vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
      vi.stubEnv("CALENDAR_SYNC_MODE", "live");
      vi.stubEnv("RIGOUR_USE_MOCKS", "");
      vi.stubEnv("GOOGLE_CALENDAR_ID", "");
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
      const config = vi.fn(async () => ({
        clientId: "calendar-client",
        clientSecret: "calendar-secret",
      }));
      registerExtensions({ oauth: { getConfig: config } });
      return config;
    }

    it("requests offline Calendar-only access and rejects a different workspace or incomplete grant", async () => {
      const config = configure();
      const owner = await member("oauth");
      const other = await member("other");
      const regular = await member("regular", "member");
      const fetch = vi.fn(async () =>
        Response.json({
          access_token: "without-refresh",
          expires_in: 3600,
          scope: calendarScope,
        }),
      );
      vi.stubGlobal("fetch", fetch);
      expect(
        (await startCalendarOAuth(request("/api/calendar/oauth/start"))).status,
      ).toBe(401);
      expect(
        (
          await startCalendarOAuth(
            request("/api/calendar/oauth/start", regular.cookie),
          )
        ).status,
      ).toBe(403);
      const { response, url, state } = await start(owner.cookie);
      expect(url.origin).toBe("https://accounts.google.com");
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        scope: calendarScope,
        access_type: "offline",
        prompt: "consent",
        client_id: "calendar-client",
        redirect_uri: `${origin}/api/calendar/oauth/callback`,
      });
      expect(response.headers.get("set-cookie")).toContain("HttpOnly");
      expect(
        (await finish(other.cookie, state, "wrong-workspace")).headers.get(
          "location",
        ),
      ).toBe(`${origin}/integrations?calendar=failed`);
      expect(fetch).not.toHaveBeenCalled();
      expect(
        (await finish(owner.cookie, state, "incomplete")).headers.get(
          "location",
        ),
      ).toBe(`${origin}/integrations?calendar=failed`);
      expect(config).toHaveBeenCalledWith("google_calendar");
      expect(await db.select().from(schema.integrationConnections)).toEqual([]);
      expect(await db.select().from(schema.userIdentities)).toEqual([]);
    });

    it.each(["replace", "disconnect"] as const)(
      "frees the sync slot immediately on %s with a pending retry",
      async (action) => {
        configure();
        const owner = await member(`calendar-${action}`);
        const other = await member(`other-${action}`);
        vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
          const url = new URL(input);
          if (url.hostname === "oauth2.googleapis.com") {
            const code = (init?.body as URLSearchParams).get("code");
            return Response.json({
              access_token: code,
              refresh_token: "test-refresh",
              expires_in: 3600,
              scope: calendarScope,
            });
          }
          const bearer = new Headers(init?.headers).get("authorization");
          return Response.json({ id: bearer?.slice("Bearer ".length) });
        });
        const old = await connect(owner, "old-calendar");
        const untouched = await connect(other, "other-calendar");
        const queue = (cookie: string) =>
          enqueueSync(request("/api/settings/sync?key=calendar_sync", cookie));
        const disconnect = (cookie: string, id: string) =>
          deleteCalendarConnection(
            request("/api/calendar/connection", cookie),
            id,
          );
        expect((await queue(owner.cookie)).status).toBe(202);
        expect((await queue(other.cookie)).status).toBe(202);
        const active = (await claimJob(owner.workspaceId))!;
        if (action === "replace")
          expect(await finishJob(active, "Calendar credentials expired.")).toBe(
            true,
          );

        expect((await disconnect(owner.cookie, untouched.id)).status).toBe(404);
        const [before] = await db
          .select()
          .from(schema.backgroundJobs)
          .where(eq(schema.backgroundJobs.id, active.id));
        expect(before.state).toBe(action === "replace" ? "queued" : "running");

        if (action === "disconnect") {
          expect((await disconnect(owner.cookie, old.id)).status).toBe(204);
          expect(await finishJob(active, "Calendar credentials expired.")).toBe(
            false,
          );
        }
        const next = await connect(owner, "new-calendar");
        expect(next.id).not.toBe(old.id);
        expect((await queue(owner.cookie)).status).toBe(202);
        const replacement = await claimJob(owner.workspaceId);
        expect(replacement?.payload).toEqual({ connectionId: next.id });
        const [stopped] = await db
          .select()
          .from(schema.backgroundJobs)
          .where(eq(schema.backgroundJobs.id, active.id));
        expect(stopped).toMatchObject({
          state: "dead_letter",
          lockedUntil: null,
        });
        expect((await claimJob(other.workspaceId))?.payload).toEqual({
          connectionId: untouched.id,
        });
      },
    );

    it("refreshes offline and keeps overlapping event IDs, pruning and clearing isolated", async () => {
      configure();
      const a = await member("alpha");
      const b = await member("bravo");
      const now = new Date();
      let empty = false;
      let fail = false;
      const refresh = vi.fn();
      const fetch = vi.fn(async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        const authorization = new Headers(init?.headers).get("authorization");
        if (url.host === "oauth2.googleapis.com") {
          const body = init?.body as URLSearchParams;
          expect(body.get("client_secret")).toBe("calendar-secret");
          if (body.get("grant_type") === "refresh_token") {
            refresh(body.get("refresh_token"));
            return Response.json({
              access_token: "access-alpha-refreshed",
              expires_in: 3600,
            });
          }
          expect(body.get("grant_type")).toBe("authorization_code");
          const code = body.get("code");
          return Response.json({
            access_token: `access-${code}`,
            refresh_token: `refresh-${code}`,
            expires_in: 3600,
            scope: calendarScope,
          });
        }
        if (url.pathname.endsWith("/primary"))
          return Response.json({
            id: authorization!.replace("Bearer access-", "") + "@calendar.test",
          });
        const slug = decodeURIComponent(url.pathname.split("/")[4]).split(
          "@",
        )[0];
        expect(url.host).toBe("www.googleapis.com");
        expect(authorization).toBe(
          `Bearer access-${slug === "alpha" ? "alpha-refreshed" : "bravo"}`,
        );
        if (slug === "alpha" && fail)
          return new Response(null, { status: 503 });
        return Response.json({
          items:
            slug === "alpha" && empty
              ? []
              : [
                  {
                    id: "shared-provider-id",
                    summary: `${slug} meeting`,
                    start: { dateTime: new Date(+now + 60_000) },
                    end: { dateTime: new Date(+now + 120_000) },
                    attendees: [{ email: `contact@${slug}.customer.test` }],
                  },
                ],
        });
      });
      vi.stubGlobal("fetch", fetch);
      const ca = await connect(a, "alpha");
      const cb = await connect(b, "bravo");
      expect(ca.refreshTokenEncrypted).not.toContain("refresh-alpha");
      await db
        .update(schema.integrationConnections)
        .set({ tokenExpiresAt: now })
        .where(eq(schema.integrationConnections.id, ca.id));
      expect(
        await Promise.all([
          getValidAccessToken(a.workspaceId, ca.id),
          getValidAccessToken(a.workspaceId, ca.id),
        ]),
      ).toEqual(["access-alpha-refreshed", "access-alpha-refreshed"]);
      expect(refresh).toHaveBeenCalledExactlyOnceWith("refresh-alpha");
      expect(
        await withWorkspaceDb(a.workspaceId, () => getConnectionTokens(ca.id)),
      ).toMatchObject({ refreshToken: "refresh-alpha" });

      const rows = () =>
        db
          .select()
          .from(schema.calendarEvents)
          .orderBy(schema.calendarEvents.title);
      expect(
        (
          await enqueueSync(
            request("/api/settings/sync?key=calendar_sync", a.cookie),
          )
        ).status,
      ).toBe(202);
      const [job] = await db
        .select()
        .from(schema.backgroundJobs)
        .where(eq(schema.backgroundJobs.workspaceId, a.workspaceId));
      expect(job.payload).toEqual({ connectionId: ca.id });
      expect(await processNextJob(a.workspaceId)).toBe(true);
      expect(await syncCalendar(b.workspaceId, cb.id, now)).toEqual({
        events: 1,
        matched: 1,
      });
      const both = await rows();
      expect(both).toMatchObject([
        {
          workspaceId: a.workspaceId,
          connectionId: ca.id,
          title: "alpha meeting",
        },
        {
          workspaceId: b.workspaceId,
          connectionId: cb.id,
          title: "bravo meeting",
        },
      ]);
      expect(both[0].id).not.toBe(both[1].id);
      const requests = fetch.mock.calls.length;
      await expect(syncCalendar(a.workspaceId, cb.id, now)).rejects.toThrow(
        "connection not found",
      );
      expect(fetch).toHaveBeenCalledTimes(requests);
      await clearCalendarEvents(a.workspaceId, cb.id);
      expect(await rows()).toEqual(both);

      fail = true;
      await expect(syncCalendar(a.workspaceId, ca.id, now)).rejects.toThrow(
        "503",
      );
      expect(await rows()).toEqual(both);
      fail = false;
      empty = true;
      expect(await syncCalendar(a.workspaceId, ca.id, now)).toEqual({
        events: 0,
        matched: 0,
      });
      expect(await rows()).toEqual([both[1]]);
      empty = false;
      await syncCalendar(a.workspaceId, ca.id, now);
      expect(
        (await deleteCalendarSync(request("/api/calendar/sync", a.cookie)))
          .status,
      ).toBe(204);
      expect(await rows()).toEqual([both[1]]);
      expect(
        (
          await deleteCalendarConnection(
            request("/api/calendar/connection", a.cookie),
            cb.id,
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await deleteCalendarConnection(
            request("/api/calendar/connection", b.cookie),
            cb.id,
          )
        ).status,
      ).toBe(204);
      expect(await rows()).toEqual([]);
    });
  },
);
