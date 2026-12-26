import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { expect, it } from "vitest";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

const connectionString = process.env.DATABASE_URL;

it.skipIf(!connectionString)(
  "migrates an empty database and seeds the same records on repeat",
  async () => {
    const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
    let created = false;
    let testPool: Pool | undefined;

    try {
      await pool.query(`CREATE DATABASE "${database}"`);
      created = true;
      const url = new URL(connectionString!);
      url.pathname = `/${database}`;
      testPool = new Pool({
        connectionString: url.href,
        connectionTimeoutMillis: 3000,
      });
      const db = drizzle(testPool, { schema });

      await migrate(db, { migrationsFolder: "drizzle" });
      await migrate(db, { migrationsFolder: "drizzle" });
      expect(await db.$count(schema.accounts)).toBe(0);

      const extraUser = (
        await db
          .insert(schema.users)
          .values({
            email: "existing@rigour.example",
            name: "Existing User",
            passwordHash: "!",
          })
          .returning()
      )[0];
      const conflict = (
        await db
          .insert(schema.accounts)
          .values({
            name: "Existing Account",
            domain: "northstar.example",
            tier: "Enterprise",
            fdeOwnerId: extraUser.id,
          })
          .returning()
      )[0];
      await expect(seedDatabase(db)).rejects.toThrow();
      expect(await db.$count(schema.users)).toBe(1);
      expect(await db.$count(schema.accounts)).toBe(1);
      await db
        .delete(schema.accounts)
        .where(eq(schema.accounts.id, conflict.id));
      await db.delete(schema.users).where(eq(schema.users.id, extraUser.id));

      const snapshot = () =>
        Promise.all([
          db.select().from(schema.users).orderBy(schema.users.id),
          db.select().from(schema.accounts).orderBy(schema.accounts.id),
          db.select().from(schema.deployments).orderBy(schema.deployments.id),
          db.select().from(schema.contacts).orderBy(schema.contacts.id),
          db.select().from(schema.asks).orderBy(schema.asks.id),
          db.select().from(schema.activities).orderBy(schema.activities.id),
        ]);
      await seedDatabase(db);
      const first = await snapshot();
      expect(first.map((rows) => rows.length)).toEqual([2, 3, 5, 5, 6, 6]);
      await seedDatabase(db);
      expect(await snapshot()).toEqual(first);

      const firewall = await db.query.asks.findFirst({
        where: eq(schema.asks.title, "Approve staging firewall rule"),
        with: { activities: true, account: true, deployment: true },
      });
      expect(firewall?.account.name).toBe("Meridian Logistics");
      expect(firewall?.activities).toHaveLength(1);
      expect(firewall?.deployment?.title).toBe("Warehouse dispatch events");
      await db
        .delete(schema.deployments)
        .where(eq(schema.deployments.id, firewall!.deployment!.id));
      const unlinked = await db.query.asks.findFirst({
        where: eq(schema.asks.id, firewall!.id),
        with: { activities: true },
      });
      expect(unlinked?.deploymentId).toBeNull();
      expect(unlinked?.activities[0].deploymentId).toBeNull();
      await db.delete(schema.asks).where(eq(schema.asks.id, firewall!.id));
      const activity = await db.query.activities.findFirst({
        where: eq(schema.activities.id, firewall!.activities[0].id),
      });
      expect(activity?.askId).toBeNull();

      await db
        .delete(schema.accounts)
        .where(eq(schema.accounts.id, firewall!.accountId));
      for (const table of [
        schema.contacts,
        schema.deployments,
        schema.asks,
        schema.activities,
      ]) {
        expect(
          await db.$count(table, eq(table.accountId, firewall!.accountId)),
        ).toBe(0);
      }
    } finally {
      try {
        await testPool?.end();
        if (created) await pool.query(`DROP DATABASE "${database}"`);
      } finally {
        await pool.end();
      }
    }
  },
  15000,
);
