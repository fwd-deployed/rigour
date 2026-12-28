import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { activeCalls } from "@/lib/calendar/active";
import {
  deleteCalendarSync,
  getActiveCalls,
  postCalendarSync,
} from "@/lib/calendar/handlers";
import { countCalendarEvents, syncCalendar } from "@/lib/calendar/store";
import { getCommandCenter } from "@/lib/command-center";
import { claimJob, enqueueJob, finishJob } from "@/lib/job-store";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { sessionCookie } from "./auth-test-fixture";
import { getDefaultWorkspaceId, withWorkspaceDb } from "./workspaces";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Calendar sync", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let workspaceId: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    workspaceId = await getDefaultWorkspaceId(db);
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("links mock events to the account, use case, and contact", async () => {
    expect(await syncCalendar(workspaceId, null)).toEqual({
      events: 3,
      matched: 2,
    });
    expect(await syncCalendar(workspaceId, null)).toEqual({
      events: 3,
      matched: 2,
    });

    const [owner] = await db.select().from(schema.users);
    const { calls } = await getCommandCenter("all", owner.id);
    expect(calls).toMatchObject([
      {
        title: "Northstar eval review",
        account: { name: "Northstar Health" },
        useCase: { title: "Safety escalation evals" },
        contacts: ["Priya Rao"],
      },
      {
        title: "Meridian dispatch sync",
        account: { name: "Meridian Logistics" },
        contacts: [],
      },
    ]);
    expect((await getCommandCenter("mine", randomUUID())).calls).toEqual([]);

    await db
      .update(schema.accounts)
      .set({ archivedAt: new Date() })
      .where(eq(schema.accounts.id, calls[0].account.id));
    expect((await getCommandCenter("all", owner.id)).calls).toHaveLength(1);
    expect(await syncCalendar(workspaceId, null)).toEqual({
      events: 3,
      matched: 1,
    });
  });

  it("requires a session and removes synced events", async () => {
    const [user] = await db.select().from(schema.users);
    const request = (cookie: string) =>
      new NextRequest("http://localhost/api/calendar/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
      });
    expect((await postCalendarSync(request(""))).status).toBe(401);
    expect((await deleteCalendarSync(request(""))).status).toBe(401);

    const cookie = await sessionCookie(db, user.id);
    expect((await postCalendarSync(request(cookie))).status).toBe(200);
    expect(await countCalendarEvents(workspaceId, null)).toBeGreaterThan(0);
    await withWorkspaceDb(workspaceId, (tx) =>
      enqueueJob(tx, { kind: "calendar_sync" }),
    );
    expect((await deleteCalendarSync(request(cookie))).status).toBe(409);
    const job = (await claimJob(workspaceId))!;
    expect((await deleteCalendarSync(request(cookie))).status).toBe(409);
    expect(await countCalendarEvents(workspaceId, null)).toBeGreaterThan(0);
    await finishJob(job);
    expect((await deleteCalendarSync(request(cookie))).status).toBe(204);
    expect(await countCalendarEvents(workspaceId, null)).toBe(0);
    vi.unstubAllEnvs();
  });

  it("finds the signed-in user's current call", async () => {
    const [user] = await db.select().from(schema.users);
    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.name, "Meridian Logistics"));
    const [useCase] = await db
      .select()
      .from(schema.useCases)
      .where(eq(schema.useCases.accountId, account.id));
    await db
      .update(schema.accounts)
      .set({ archivedAt: null })
      .where(eq(schema.accounts.id, account.id));
    const now = new Date();
    const at = (minutes: number) => new Date(+now + minutes * 60_000);
    const call = (title: string, from: number, attendee: string) => ({
      workspaceId,
      externalId: title,
      title,
      startsAt: at(from),
      endsAt: at(from + 60),
      attendeeEmails: [attendee],
      accountId: account.id,
      useCaseId: useCase.id,
    });
    await db
      .insert(schema.calendarEvents)
      .values([
        call("colleague", -5, "someone@rigour.example"),
        call("soon", 3, user.email.toLowerCase()),
        call("running", -30, user.email.toLowerCase()),
        call("later", 20, user.email.toLowerCase()),
        call("over", -61, user.email.toLowerCase()),
      ]);

    const calls = await activeCalls(user.email.toUpperCase(), now);
    expect(calls.map(({ title, attending }) => [title, attending])).toEqual([
      ["running", true],
      ["soon", true],
      ["colleague", false],
    ]);
    expect(calls[0]).toMatchObject({
      account: { id: account.id, name: "Meridian Logistics" },
      useCase: { id: useCase.id, stage: useCase.stage },
    });
    expect(calls[0]).not.toHaveProperty("attendees");

    const request = (cookie: string) =>
      new NextRequest("http://localhost/api/calendar/active", {
        headers: { cookie },
      });
    expect((await getActiveCalls(request(""))).status).toBe(401);
    const response = await getActiveCalls(
      request(await sessionCookie(db, user.id)),
    );
    expect((await response.json()).calls).toHaveLength(3);
    vi.unstubAllEnvs();

    await db
      .update(schema.accounts)
      .set({ archivedAt: now })
      .where(eq(schema.accounts.id, account.id));
    expect(await activeCalls(user.email, now)).toEqual([]);
  });

  it("offers a call in progress in the mock feed only on request", async () => {
    await db.update(schema.accounts).set({ archivedAt: null });
    vi.stubEnv("CALENDAR_MOCK_LIVE_CALL", "true");
    expect((await syncCalendar(workspaceId, null)).events).toBe(4);
    expect(await activeCalls("maya@rigour.example")).toMatchObject([
      { title: "Northstar architecture call", attending: true },
    ]);
    vi.unstubAllEnvs();
  });
});
