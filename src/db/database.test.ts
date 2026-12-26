import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import {
  createActivity,
  deleteActivity,
  InvalidActivity,
  listActivities,
  updateActivity,
} from "@/lib/activity-store";
import {
  createAsk,
  deleteAsk,
  InvalidAskDeployment,
  listAsks,
  updateAsk,
} from "@/lib/ask-store";
import {
  InvalidDeploymentAccount,
  updateDeployment,
} from "@/lib/deployment-store";
import * as databaseModule from "./index";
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
      const deploymentId = firewall!.deployment!.id;
      const originalAccount = firewall!.accountId;
      const northstar = first[1].find(
        ({ name }) => name === "Northstar Health",
      )!;
      const getDb = vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
      try {
        await expect(
          updateDeployment(deploymentId, { accountId: randomUUID() }),
        ).rejects.toBeInstanceOf(InvalidDeploymentAccount);
        expect(await snapshot()).toEqual(first);

        const moved = await updateDeployment(deploymentId, {
          accountId: northstar.id,
        });
        expect(moved?.accountId).toBe(northstar.id);
        const [, , , , movedAsks, movedActivities] = await snapshot();
        for (const [actual, before] of [
          [movedAsks, first[4]],
          [movedActivities, first[5]],
        ] as const) {
          expect(actual).toEqual(
            before.map((row) =>
              row.deploymentId === deploymentId
                ? { ...row, accountId: northstar.id }
                : row,
            ),
          );
        }

        const [unlinkedDeployment] = await db
          .insert(schema.deployments)
          .values({
            accountId: originalAccount,
            title: "Unlinked deployment",
            stage: "Scoping",
            fdeOwnerId: firewall!.deployment!.fdeOwnerId,
          })
          .returning({ id: schema.deployments.id });
        const movedUnlinked = await updateDeployment(unlinkedDeployment.id, {
          accountId: northstar.id,
        });
        expect(movedUnlinked?.accountId).toBe(northstar.id);
        const [, , , , unlinkedAsks, unlinkedActivities] = await snapshot();
        expect(unlinkedAsks).toEqual(movedAsks);
        expect(unlinkedActivities).toEqual(movedActivities);
        await updateDeployment(deploymentId, { accountId: originalAccount });

        const initialActivity = await db.query.accounts.findFirst({
          where: eq(schema.accounts.id, originalAccount),
        });
        const askFields = {
          accountId: originalAccount,
          deploymentId,
          title: "Verify ask CRUD",
          kind: "Blocker",
          status: "Blocked",
          waitingOn: "Customer",
          priority: "P1",
          description: null,
          externalUrl: null,
          tags: [],
        } as const;
        await expect(
          createAsk({
            ...askFields,
            tags: [],
            deploymentId: unlinkedDeployment.id,
          }),
        ).rejects.toBeInstanceOf(InvalidAskDeployment);
        expect(
          await db.query.accounts.findFirst({
            where: eq(schema.accounts.id, originalAccount),
          }),
        ).toEqual(initialActivity);

        const createdAsk = await createAsk({
          ...askFields,
          accountId: originalAccount.toUpperCase(),
          tags: [],
        });
        expect(createdAsk?.title).toBe(askFields.title);
        expect(createdAsk?.accountId).toBe(originalAccount);
        const bumped = await db.query.accounts.findFirst({
          where: eq(schema.accounts.id, originalAccount),
        });
        expect(bumped!.lastActivityAt!.getTime()).toBeGreaterThan(
          initialActivity!.lastActivityAt!.getTime(),
        );
        const askFilters = {
          accountId: originalAccount,
          deploymentId,
          kind: "Blocker",
          status: "Blocked",
          waitingOn: "Customer",
        } as const;
        expect((await listAsks(askFilters)).map(({ id }) => id)).toEqual([
          createdAsk!.id,
          firewall!.id,
        ]);
        await expect(
          updateAsk(createdAsk!.id, { deploymentId: unlinkedDeployment.id }),
        ).rejects.toBeInstanceOf(InvalidAskDeployment);
        const resolved = await updateAsk(createdAsk!.id, { status: "Done" });
        expect(resolved).toMatchObject({ status: "Done", deploymentId });
        expect((await listAsks(askFilters)).map(({ id }) => id)).toEqual([
          firewall!.id,
        ]);
        expect(await deleteAsk(createdAsk!.id)).toBe(true);

        const otherDeployment = first[2].find(
          (row) => row.accountId === originalAccount && row.id !== deploymentId,
        )!;
        const [linkedActivity] = firewall!.activities;
        const activitiesSnapshot = async () => (await snapshot())[5];
        const activitiesBefore = await activitiesSnapshot();
        await expect(
          updateAsk(firewall!.id, { deploymentId: unlinkedDeployment.id }),
        ).rejects.toBeInstanceOf(InvalidAskDeployment);
        expect(await activitiesSnapshot()).toEqual(activitiesBefore);

        for (const nextId of [otherDeployment.id, null, deploymentId]) {
          expect(
            await updateAsk(firewall!.id, { deploymentId: nextId }),
          ).toMatchObject({
            deploymentId: nextId,
          });
          expect(await activitiesSnapshot()).toEqual(
            activitiesBefore.map((row) =>
              row.id === linkedActivity.id
                ? { ...row, deploymentId: nextId }
                : row,
            ),
          );
        }

        const latest = await db.query.accounts.findFirst({
          where: eq(schema.accounts.id, originalAccount),
        });
        const activityFields = {
          accountId: originalAccount.toUpperCase(),
          deploymentId: deploymentId.toUpperCase(),
          askId: firewall!.id.toUpperCase(),
          kind: "Follow-up",
          summary: "Verify follow-up completion",
          dueAt: new Date("2027-04-25T12:00:00Z"),
        } as const;
        for (const invalid of [
          { deploymentId: unlinkedDeployment.id },
          { deploymentId: otherDeployment.id },
          { deploymentId: null },
        ]) {
          await expect(
            createActivity(
              { ...activityFields, ...invalid },
              linkedActivity.authorId,
            ),
          ).rejects.toBeInstanceOf(InvalidActivity);
        }
        expect(
          await db.query.accounts.findFirst({
            where: eq(schema.accounts.id, originalAccount),
          }),
        ).toEqual(latest);
        await db
          .update(schema.accounts)
          .set({ lastActivityAt: null })
          .where(eq(schema.accounts.id, originalAccount));
        const logged = await createActivity(
          activityFields,
          linkedActivity.authorId,
        );
        expect(logged).toMatchObject({
          accountId: originalAccount,
          deploymentId,
          askId: firewall!.id,
        });
        const touched = await db.query.accounts.findFirst({
          where: eq(schema.accounts.id, originalAccount),
        });
        expect(touched?.lastActivityAt).toEqual(logged?.occurredAt);

        const scope = { accountId: originalAccount, deploymentId };
        const open = () => listActivities({ ...scope, openFollowups: true });
        expect((await open())[0]).toMatchObject({
          id: logged!.id,
          author: { name: "Alex Rivera" },
          deployment: { title: "Warehouse dispatch events" },
          ask: { title: firewall!.title },
        });
        expect(
          (await updateActivity(logged!.id, { completed: true }))?.completedAt,
        ).toBeInstanceOf(Date);
        expect((await open()).map(({ id }) => id)).toEqual([linkedActivity.id]);
        expect((await listActivities(scope))[0]).toMatchObject({
          id: logged!.id,
          completedAt: expect.any(Date),
        });
        expect(
          (await updateActivity(logged!.id, { completed: false, dueAt: null }))
            ?.completedAt,
        ).toBeNull();
        expect((await open())[0]).toMatchObject({
          id: logged!.id,
          dueAt: null,
        });
        expect(await deleteActivity(logged!.id)).toBe(true);

        const day = 24 * 60 * 60 * 1000;
        const currentActivity = logged!.occurredAt;
        const backdated = new Date(+currentActivity - 10 * day);
        const older = new Date(+currentActivity - 14 * day);
        for (const [previous, expected] of [
          [currentActivity, currentActivity],
          [older, backdated],
          [null, backdated],
        ] as const) {
          await db
            .update(schema.accounts)
            .set({ lastActivityAt: previous })
            .where(eq(schema.accounts.id, originalAccount));
          const historical = await createActivity(
            { ...activityFields, occurredAt: backdated },
            linkedActivity.authorId,
          );
          expect(historical?.occurredAt).toEqual(backdated);
          const account = await db.query.accounts.findFirst({
            where: eq(schema.accounts.id, originalAccount),
          });
          expect(account?.lastActivityAt).toEqual(expected);
          expect(await deleteActivity(historical!.id)).toBe(true);
        }
      } finally {
        getDb.mockRestore();
      }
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
