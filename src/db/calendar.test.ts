import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { deleteCalendarSync, postCalendarSync } from "@/lib/calendar/handlers";
import { countCalendarEvents, syncCalendar } from "@/lib/calendar/store";
import { getCommandCenter } from "@/lib/command-center";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)("Calendar sync", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedDatabase(db);
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
  }, 15000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("links mock events to the account, use case, and contact", async () => {
    expect(await syncCalendar()).toEqual({ events: 3, matched: 2 });
    expect(await syncCalendar()).toEqual({ events: 3, matched: 2 });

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
    expect(await syncCalendar()).toEqual({ events: 3, matched: 1 });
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

    vi.stubEnv("SESSION_SECRET", "s".repeat(32));
    const cookie = `${SESSION_COOKIE}=${createSessionToken(user.id, "s".repeat(32))}`;
    expect((await postCalendarSync(request(cookie))).status).toBe(200);
    expect(await countCalendarEvents()).toBeGreaterThan(0);
    expect((await deleteCalendarSync(request(cookie))).status).toBe(204);
    expect(await countCalendarEvents()).toBe(0);
    vi.unstubAllEnvs();
  });
});
