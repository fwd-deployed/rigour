import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

describe("Rigour schema", () => {
  it("defines the v1 enums", () => {
    expect(schema.accountTier.enumValues).toEqual([
      "Enterprise",
      "Mid-Market",
      "Startup",
    ]);
    expect(schema.accountHealth.enumValues).toEqual(["Green", "Yellow", "Red"]);
    expect(schema.stageOfUseCase.enumValues).toEqual([
      "Scoping",
      "Validation",
      "Building",
      "Live",
      "Handover",
      "Paused",
    ]);
    expect(schema.contactPersona.enumValues).toEqual([
      "Champion",
      "Technical Lead",
      "Exec Sponsor",
      "Operator",
    ]);
    expect(schema.askKind.enumValues).toEqual([
      "Delivery Task",
      "Blocker",
      "Product Feedback",
      "Integration Promise",
    ]);
    expect(schema.askWaitingOn.enumValues).toEqual([
      "FDE",
      "Customer",
      "Core Product",
    ]);
    expect(schema.askStatus.enumValues).toEqual([
      "Open",
      "In Progress",
      "Blocked",
      "Done",
      "Won't Do",
    ]);
    expect(schema.askPriority.enumValues).toEqual(["P0", "P1", "P2"]);
    expect(schema.activityKind.enumValues).toEqual([
      "Call",
      "Slack Decision",
      "Milestone",
      "Note",
      "Follow-up",
    ]);
    expect(schema.workspaceRole.enumValues).toEqual([
      "owner",
      "admin",
      "member",
      "viewer",
    ]);
  });

  it("puts defaults and delete policies on the database schema", () => {
    const tables = [
      schema.users,
      schema.accounts,
      schema.useCases,
      schema.deployments,
      schema.contacts,
      schema.asks,
      schema.activities,
    ];
    for (const table of tables) {
      expect(table.id).toMatchObject({ primary: true, hasDefault: true });
    }

    expect(schema.users.email.isUnique).toBe(true);
    expect(schema.accounts.health.default).toBe("Green");
    expect(schema.accounts.arr.notNull).toBe(false);
    expect(schema.asks.tags.getSQLType()).toBe("text[]");

    for (const table of [
      schema.useCases,
      schema.deployments,
      schema.contacts,
      schema.asks,
      schema.activities,
    ]) {
      const key = getTableConfig(table).foreignKeys.find(
        (key) => key.reference().foreignTable === schema.accounts,
      );
      expect(key?.reference().columns.map(({ name }) => name)).toEqual([
        table.workspaceId.name,
        table.accountId.name,
      ]);
      expect(key?.onDelete).toBe("cascade");
    }

    for (const [table, column] of [
      [schema.useCases, schema.useCases.deploymentId],
      [schema.asks, schema.asks.useCaseId],
      [schema.activities, schema.activities.useCaseId],
      [schema.activities, schema.activities.askId],
    ] as const) {
      const key = getTableConfig(table).foreignKeys.find((key) =>
        key.reference().columns.some(({ name }) => name === column.name),
      );
      expect(column.notNull).toBe(false);
      expect(key?.reference().columns.map(({ name }) => name)).toEqual([
        table.workspaceId.name,
        column.name,
      ]);
      expect(key?.onDelete).toBe("set null");
    }
  });

  it("defines integration connections and account-linked context chunks", () => {
    expect(schema.integrationAuthType.enumValues).toEqual([
      "oauth",
      "api_token",
    ]);
    expect(schema.contextChunks.embedding.getSQLType()).toBe("vector(1536)");

    const keys = getTableConfig(schema.contextChunks).foreignKeys.map((key) => [
      key.reference().foreignTable,
      key.onDelete,
    ]);
    expect(keys).toEqual([
      [schema.workspaces, "cascade"],
      [schema.accounts, "cascade"],
      [schema.useCases, "set null"],
      [schema.integrationConnections, "set null"],
    ]);
    expect(schema.contextChunks.accountId.notNull).toBe(true);
  });
});
