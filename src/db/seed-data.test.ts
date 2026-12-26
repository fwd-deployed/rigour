import { describe, expect, it } from "vitest";
import { demoData } from "./seed-data";

const now = new Date("2026-07-18T20:00:00Z");
const data = demoData(now);

describe("Rigour demo data", () => {
  it("provides the expected fixtures with stable unique IDs", () => {
    const later = demoData(new Date("2026-07-19T20:00:00Z"));
    expect(data.users).toHaveLength(2);
    expect(data.accounts).toHaveLength(3);
    expect(data.deployments).toHaveLength(6);
    const fixtures = Object.values(data).flat();
    expect(new Set(fixtures.map(({ id }) => id)).size).toBe(fixtures.length);
    expect(
      Object.values(later)
        .flat()
        .map(({ id }) => id),
    ).toEqual(fixtures.map(({ id }) => id));
    expect(data.users.every(({ passwordHash }) => passwordHash === "!")).toBe(
      true,
    );
  });

  it("uses existing owners and only links records in the same account", () => {
    const users = new Set(data.users.map(({ id }) => id));
    const accounts = new Set(data.accounts.map(({ id }) => id));
    const deployments = new Map(
      data.deployments.map((row) => [row.id, row.accountId]),
    );
    const asks = new Map(data.asks.map((row) => [row.id, row.accountId]));

    for (const row of [...data.accounts, ...data.deployments]) {
      expect(users.has(row.fdeOwnerId)).toBe(true);
    }
    for (const row of [
      ...data.deployments,
      ...data.contacts,
      ...data.asks,
      ...data.activities,
    ]) {
      expect(accounts.has(row.accountId)).toBe(true);
      if ("deploymentId" in row && row.deploymentId) {
        expect(deployments.get(row.deploymentId)).toBe(row.accountId);
      }
    }
    for (const row of data.activities) {
      expect(users.has(row.authorId)).toBe(true);
      if ("askId" in row && row.askId)
        expect(asks.get(row.askId)).toBe(row.accountId);
    }
  });

  it("exercises quiet accounts, follow-ups, blockers and cross-account feedback", () => {
    for (const account of data.accounts) {
      const events = [
        ...data.activities
          .filter((row) => row.accountId === account.id)
          .map((row) => row.occurredAt.getTime()),
        ...data.asks
          .filter((row) => row.accountId === account.id)
          .map((row) => row.createdAt.getTime()),
      ];
      expect(account.lastActivityAt.getTime()).toBe(Math.max(...events));
    }

    const quietCutoff = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    expect(
      data.accounts.filter(
        ({ id, lastActivityAt }) =>
          lastActivityAt.getTime() < quietCutoff &&
          data.deployments.some(
            ({ accountId, stage }) =>
              accountId === id && !["Paused", "Handover"].includes(stage),
          ),
      ),
    ).toHaveLength(1);
    const openFollowUps = data.activities.flatMap((row) =>
      row.kind === "Follow-up" &&
      !("completedAt" in row && row.completedAt) &&
      "dueAt" in row &&
      row.dueAt
        ? [row.dueAt]
        : [],
    );
    expect(openFollowUps.some((dueAt) => dueAt < now)).toBe(true);
    expect(openFollowUps.some((dueAt) => dueAt > now)).toBe(true);
    expect(
      data.asks.some(
        (row) => row.kind === "Blocker" && row.waitingOn === "Customer",
      ),
    ).toBe(true);
    expect(data.asks.some((row) => row.kind === "Integration Promise")).toBe(
      true,
    );
    const feedbackAccounts = new Set(
      data.asks
        .filter(
          (row) =>
            row.kind === "Product Feedback" &&
            "tags" in row &&
            row.tags?.includes("audit-export"),
        )
        .map((row) => row.accountId),
    );
    expect(feedbackAccounts.size).toBe(2);
  });
});
