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
import { getCommandCenter, triageDayMs } from "@/lib/command-center";
import {
  InvalidDeploymentAccount,
  updateDeployment,
} from "@/lib/deployment-store";
import { searchWorkspace } from "@/lib/search-store";
import { listFeedback } from "@/lib/feedback";
import * as session from "@/lib/session";
import { loadStatusExport } from "@/lib/status-export-action";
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
      expect(first.map((rows) => rows.length)).toEqual([2, 3, 6, 5, 6, 6]);
      await seedDatabase(db);
      expect(await snapshot()).toEqual(first);

      const searchDb = vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
      try {
        const maya = first[0].find(({ name }) => name === "Maya Chen")!;
        const safety = first[2].find(
          ({ title }) => title === "Safety escalation evals",
        )!;
        const user = vi.spyOn(session, "currentUser").mockResolvedValue(null);
        try {
          expect(await loadStatusExport("deployment", safety.id)).toBeNull();
          user.mockResolvedValue(maya);
          expect(await loadStatusExport("account", "invalid")).toBeNull();
          const accountExport = await loadStatusExport(
            "account",
            safety.accountId,
          );
          expect(accountExport?.markdown).toContain("Clinical intake triage");
          expect(accountExport?.markdown).toContain("Support audit log export");
          expect(accountExport?.markdown).not.toContain(
            "Export dispatch audit history",
          );
          const deploymentExport = await loadStatusExport(
            "deployment",
            safety.id,
          );
          expect(deploymentExport?.markdown).toContain(
            "Support audit log export",
          );
          expect(deploymentExport?.markdown).toContain(
            "Confirm the escalation holdout set with Priya.",
          );
          expect(deploymentExport?.markdown).not.toContain("Triage is live");
          expect(deploymentExport?.filename).toMatch(
            /^rigour-safety-escalation-evals-status-\d{4}-\d{2}-\d{2}\.md$/,
          );
        } finally {
          user.mockRestore();
        }
        const items = await listFeedback({});
        expect(items).toHaveLength(2);
        expect(items.every((item) => item.kind === "Product Feedback")).toBe(
          true,
        );
        const linked = items.find(
          (item) => item.account.name === "Northstar Health",
        )!;
        const unlinked = items.find(
          (item) => item.account.name === "Meridian Logistics",
        )!;
        expect(linked).toMatchObject({
          account: { tier: "Enterprise" },
          ownerName: "Maya Chen",
          deployment: { title: "Safety escalation evals" },
        });
        await db
          .update(schema.asks)
          .set({
            externalUrl: "https://github.com/example/rigour/issues/10",
            status: "In Progress",
            updatedAt: new Date("2027-12-01"),
          })
          .where(eq(schema.asks.id, linked.id));
        await db
          .update(schema.asks)
          .set({ updatedAt: new Date("2027-11-01") })
          .where(eq(schema.asks.id, unlinked.id));
        expect((await listFeedback({})).map(({ id }) => id)).toEqual([
          linked.id,
          unlinked.id,
        ]);
        await db
          .update(schema.asks)
          .set({ priority: "P0" })
          .where(eq(schema.asks.id, unlinked.id));
        expect((await listFeedback({})).map(({ id }) => id)).toEqual([
          unlinked.id,
          linked.id,
        ]);
        for (const filter of [
          { status: "In Progress" },
          { priority: "P1" },
          { accountId: linked.account.id },
          { linked: "linked" },
          { tag: "compliance" },
        ] as const) {
          expect((await listFeedback(filter)).map(({ id }) => id)).toEqual([
            linked.id,
          ]);
        }
        expect(
          (await listFeedback({ linked: "unlinked" })).map(({ id }) => id),
        ).toEqual([unlinked.id]);
        await db
          .update(schema.accounts)
          .set({ archivedAt: new Date() })
          .where(eq(schema.accounts.id, unlinked.account.id));
        expect((await listFeedback({})).map(({ id }) => id)).toEqual([
          linked.id,
        ]);
        await db
          .update(schema.accounts)
          .set({ archivedAt: null })
          .where(eq(schema.accounts.id, unlinked.account.id));
        for (const original of first[4].filter(
          ({ id }) => id === linked.id || id === unlinked.id,
        )) {
          const { status, priority, externalUrl, updatedAt } = original;
          await db
            .update(schema.asks)
            .set({ status, priority, externalUrl, updatedAt })
            .where(eq(schema.asks.id, original.id));
        }
        const recent = await searchWorkspace("");
        expect(recent.accounts).toHaveLength(3);
        expect(recent.deployments).toHaveLength(5);
        expect(recent.deployments.map(({ label }) => label)).not.toContain(
          "Site telemetry pilot",
        );
        expect(recent.contacts).toEqual([]);
        expect(recent.asks).toEqual([]);
        expect((await searchWorkspace("hEALTHCARE")).accounts[0]).toMatchObject(
          {
            label: "Northstar Health",
            subtitle: "Healthcare",
          },
        );
        expect((await searchWorkspace("95%")).deployments[0]?.label).toBe(
          "Clinical intake triage",
        );
        const contact = first[3].find(({ email }) => email)!;
        const match = (await searchWorkspace(contact.email!)).contacts[0];
        expect(match).toMatchObject({
          label: contact.name,
          href: `/accounts/${contact.accountId}#contact-${contact.id}`,
        });
        const seededAsk = first[4].find(({ title }) =>
          title.includes("firewall"),
        )!;
        expect((await searchWorkspace("FIREWALL")).asks[0]).toMatchObject({
          label: seededAsk.title,
          href: `/deployments/${seededAsk.deploymentId}?tab=asks#ask-${seededAsk.id}`,
        });
        const [archived] = await db
          .insert(schema.accounts)
          .values({
            name: String.raw`Triage%_C:\ops`,
            tier: "Startup",
            fdeOwnerId: first[0][0].id,
          })
          .returning();
        const [deployment] = await db
          .insert(schema.deployments)
          .values({
            accountId: archived.id,
            title: archived.name,
            stage: "Building",
            fdeOwnerId: archived.fdeOwnerId,
          })
          .returning();
        await db.insert(schema.contacts).values({
          accountId: archived.id,
          name: archived.name,
          persona: "Operator",
        });
        await db.insert(schema.asks).values({
          accountId: archived.id,
          deploymentId: deployment.id,
          title: archived.name,
          kind: "Blocker",
          waitingOn: "FDE",
          status: "Open",
          priority: "P1",
        });
        const matchLiteral = await searchWorkspace(String.raw`%_C:\ops`);
        expect(Object.values(matchLiteral).map((rows) => rows.length)).toEqual([
          1, 1, 1, 1,
        ]);
        await db
          .update(schema.accounts)
          .set({ archivedAt: new Date() })
          .where(eq(schema.accounts.id, archived.id));
        expect(await searchWorkspace(archived.name)).toEqual({
          accounts: [],
          deployments: [],
          contacts: [],
          asks: [],
        });
        await db
          .delete(schema.accounts)
          .where(eq(schema.accounts.id, archived.id));
      } finally {
        searchDb.mockRestore();
      }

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

        const asOf = logged!.occurredAt;
        const kestrel = first[1].find(({ name }) => name === "Kestrel Energy")!;
        const diag = first[2].find(
          ({ title }) => title === "Field diagnostics rollout",
        )!;
        const alex = linkedActivity.authorId;
        const maya = northstar.fdeOwnerId;
        const cutoff = new Date(+asOf - 7 * triageDayMs);
        await db
          .update(schema.accounts)
          .set({ lastActivityAt: cutoff })
          .where(eq(schema.accounts.id, originalAccount));
        const setKestrelStage = (stage: schema.Deployment["stage"]) =>
          db
            .update(schema.deployments)
            .set({ stage, targetGoLiveDate: "2027-05-01" })
            .where(eq(schema.deployments.id, diag.id));
        for (const stage of ["Paused", "Handover"] as const) {
          await setKestrelStage(stage);
          const gated = await getCommandCenter("all", alex, asOf);
          expect(gated.quietAccounts).toEqual([]);
          expect(gated.goLives.some(({ id }) => id === diag.id)).toBe(false);
        }
        await setKestrelStage("Live");
        const live = await getCommandCenter("all", alex, asOf);
        expect(live.quietAccounts.map(({ id }) => id)).toContain(kestrel.id);
        expect(live.goLives.some(({ id }) => id === diag.id)).toBe(false);
        await setKestrelStage("Scoping");
        await db
          .update(schema.accounts)
          .set({ lastActivityAt: null })
          .where(eq(schema.accounts.id, northstar.id));
        const [unlinkedFollowup, tiedFollowup] = await db
          .insert(schema.activities)
          .values([
            {
              accountId: originalAccount,
              kind: "Follow-up",
              summary: "Unlinked follow-up",
              authorId: maya,
              occurredAt: asOf,
            },
            {
              accountId: originalAccount,
              deploymentId,
              kind: "Follow-up",
              summary: "Recent follow-up",
              authorId: alex,
              occurredAt: asOf,
              dueAt: linkedActivity.dueAt,
            },
          ])
          .returning();
        const askBase = {
          accountId: originalAccount,
          waitingOn: "Core Product",
          priority: "P0",
        } as const;
        const [blockedTask] = await db
          .insert(schema.asks)
          .values([
            {
              ...askBase,
              title: "Blocked task",
              kind: "Delivery Task",
              status: "Blocked",
              updatedAt: asOf,
            },
            {
              ...askBase,
              title: "Closed blocker",
              kind: "Blocker",
              status: "Done",
            },
            {
              ...askBase,
              title: "Declined blocker",
              kind: "Blocker",
              status: "Won't Do",
            },
          ])
          .returning();
        await db
          .update(schema.asks)
          .set({ updatedAt: new Date(+asOf - triageDayMs) })
          .where(eq(schema.asks.id, firewall!.id));
        await db
          .update(schema.deployments)
          .set({ fdeOwnerId: maya })
          .where(eq(schema.deployments.id, deploymentId));

        const all = await getCommandCenter("all", alex, asOf);
        const seededUpcoming = first[5].find(({ summary }) =>
          summary.includes("holdout set"),
        )!;
        expect(all.followups.map(({ id, overdue }) => [id, overdue])).toEqual([
          [tiedFollowup.id, true],
          [linkedActivity.id, true],
          [seededUpcoming.id, false],
          [unlinkedFollowup.id, false],
        ]);
        expect(all.blockers.map(({ title }) => title)).toEqual([
          "Blocked task",
          firewall!.title,
          "Share a representative telemetry sample",
        ]);
        expect(all.quietAccounts.map(({ id }) => id)).toEqual([
          northstar.id,
          kestrel.id,
        ]);
        const sortedDates = all.goLives.map(
          ({ targetGoLiveDate }) => targetGoLiveDate,
        );
        expect(sortedDates).toEqual([...sortedDates].sort());
        expect(all.goLives.map(({ title }) => title).sort()).toEqual([
          "Exception routing",
          "Field diagnostics rollout",
          "Safety escalation evals",
          "Warehouse dispatch events",
        ]);
        const mine = await getCommandCenter("mine", alex, asOf);
        expect(mine.followups.map(({ id }) => id)).toEqual([
          unlinkedFollowup.id,
        ]);
        expect(mine.blockers.map(({ id }) => id)).toEqual([blockedTask.id]);
        expect(mine.quietAccounts).toEqual([]);
        expect(mine.goLives.map(({ title }) => title)).toEqual([
          "Exception routing",
        ]);
        await db
          .update(schema.accounts)
          .set({ archivedAt: asOf })
          .where(eq(schema.accounts.id, kestrel.id));
        const active = await getCommandCenter("all", alex, asOf);
        expect(active.quietAccounts.map(({ id }) => id)).toEqual([
          northstar.id,
        ]);
        expect(
          active.blockers.some(({ account }) => account.id === kestrel.id),
        ).toBe(false);
        expect(
          active.goLives.some(({ account }) => account.id === kestrel.id),
        ).toBe(false);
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
