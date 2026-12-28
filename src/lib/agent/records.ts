import { and, desc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { accounts, activities, asks, deployments, useCases } from "@/db/schema";
import { onDeployment } from "../context-search";
import type { AgentScope } from "./types";

export type ResolvedScope = {
  label: string;
  accountId?: string;
  useCaseId?: string;
  deploymentId?: string;
};

/** Undefined when the record is missing or its account is archived. */
export async function resolveScope(
  scope: AgentScope | undefined,
): Promise<ResolvedScope | undefined> {
  if (!scope) return { label: "Whole workspace" };
  return withActiveWorkspaceDb(async (db) => {
    const table = {
      account: accounts,
      useCase: useCases,
      deployment: deployments,
    }[scope.type];
    const [record] = await db
      .select()
      .from(table)
      .where(eq(table.id, scope.id));
    if (!record) return undefined;
    const accountId = "accountId" in record ? record.accountId : record.id;
    const [account] = await db
      .select({ name: accounts.name })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)));
    if (!account) return undefined;
    return {
      label: "title" in record ? record.title : record.name,
      accountId,
      useCaseId: scope.type === "useCase" ? scope.id : undefined,
      deploymentId: scope.type === "deployment" ? scope.id : undefined,
    };
  });
}

export type RecordSource = {
  source_type: "account" | "use_case" | "deployment" | "ask" | "activity";
  url: string;
  text: string;
  /** Breaks ties between records that match the question equally. */
  weight: number;
};

const limit = 20;
const budget = 14_000;
const textLength = 900;

const fields = (entries: [string, unknown][]) =>
  entries
    .filter(
      ([, value]) => ![null, undefined, false, ""].includes(value as never),
    )
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");

export const words = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).map((word) =>
      word.replace(/(ed|ing|ers?|s)$/, ""),
    ),
  );

// The records closest to the question that fit in the model's context.
export function rankRecords(records: RecordSource[], question: string) {
  const asked = words(question);
  const score = (record: RecordSource) =>
    [...words(record.text)].filter((word) => asked.has(word)).length * 10 +
    record.weight;
  let used = 0;
  return records
    .map((record) => ({ record, score: score(record) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ record }) => ({
      ...record,
      text: record.text.slice(0, textLength),
    }))
    .filter((record) => (used += record.text.length) <= budget);
}

// CRM records in scope. Unlike indexed chunks, these are always current.
export async function recordSources(
  scope: ResolvedScope,
): Promise<RecordSource[]> {
  return withActiveWorkspaceDb(async (db) => {
    const active = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(isNull(accounts.archivedAt));
    const inScope = scope.accountId
      ? eq(accounts.id, scope.accountId)
      : isNull(accounts.archivedAt);
    const owned = (column: AnyPgColumn) =>
      scope.accountId ? eq(column, scope.accountId) : inArray(column, active);

    // Applied in SQL, so the row limits count only records on this page.
    const onPage = (useCaseId: AnyPgColumn) => {
      if (scope.useCaseId) return eq(useCaseId, scope.useCaseId);
      if (scope.deploymentId)
        return onDeployment(db, useCaseId, scope.deploymentId);
    };

    const [accountRows, projects, topology, openAsks, recent] =
      await Promise.all([
        db.select().from(accounts).where(inScope),
        db.select().from(useCases).where(owned(useCases.accountId)),
        db.select().from(deployments).where(owned(deployments.accountId)),
        db
          .select()
          .from(asks)
          .where(
            and(
              owned(asks.accountId),
              onPage(asks.useCaseId),
              notInArray(asks.status, ["Done", "Won't Do"]),
            ),
          )
          .orderBy(desc(asks.createdAt))
          .limit(200),
        db
          .select()
          .from(activities)
          .where(and(owned(activities.accountId), onPage(activities.useCaseId)))
          .orderBy(desc(activities.occurredAt))
          .limit(30),
      ]);
    const names = new Map(accountRows.map((row) => [row.id, row.name]));
    const titles = new Map(projects.map((row) => [row.id, row.title]));
    const linked = new Set(
      projects
        .filter((row) => row.deploymentId === scope.deploymentId)
        .map((row) => row.id),
    );
    const day = (date: Date) => date.toISOString().slice(0, 10);

    return [
      ...accountRows.map((row): RecordSource => ({
        source_type: "account",
        url: `/accounts/${row.id}`,
        weight: scope.accountId ? 5 : 0,
        text: fields([
          ["Account", row.name],
          ["Tier", row.tier],
          ["Health", row.health],
          ["Industry", row.industry],
          ["Environment notes", row.environmentNotes],
        ]),
      })),
      ...projects
        .filter(
          (row) =>
            (!scope.useCaseId || row.id === scope.useCaseId) &&
            (!scope.deploymentId || linked.has(row.id)),
        )
        .map((row): RecordSource => ({
          source_type: "use_case",
          url: `/use-cases/${row.id}`,
          weight: 4,
          text: fields([
            ["Use case", row.title],
            ["Account", names.get(row.accountId)],
            ["Stage", row.stage],
            ["Target go-live", row.targetGoLiveDate],
            ["Success criteria", row.successCriteria],
            ["Promised integrations", row.promisedIntegrations],
            ["Compliance notes", row.complianceNotes],
          ]),
        })),
      ...topology
        .filter((row) => {
          if (scope.deploymentId) return row.id === scope.deploymentId;
          if (!scope.useCaseId) return true;
          return projects.some(
            (item) =>
              item.id === scope.useCaseId && item.deploymentId === row.id,
          );
        })
        .map((row): RecordSource => ({
          source_type: "deployment",
          url: `/deployments/${row.id}`,
          weight: 3,
          text: fields([
            ["Deployment", row.name],
            ["Account", names.get(row.accountId)],
            ["Type", row.deploymentType],
            ["Environment", row.environment],
            ["Status", row.status],
            ["Cloud", row.cloudProvider],
            ["Region", row.region],
            ["Networking", row.networkingStack],
            [
              "Connectors",
              row.connectors
                .map(
                  (item) =>
                    `${item.name} (${item.kind}, ${item.endpointOrTarget}, ${item.status})`,
                )
                .join("; "),
            ],
            ["Security and compliance", row.securityAndComplianceNotes],
          ]),
        })),
      ...openAsks.map((row): RecordSource => {
        const blocker = row.kind === "Blocker" || row.status === "Blocked";
        return {
          source_type: "ask",
          url: `/accounts/${row.accountId}?tab=asks`,
          weight: (blocker ? 6 : 1) + (row.priority === "P0" ? 2 : 0),
          text: fields([
            [blocker ? "Open blocker" : "Open ask", row.title],
            ["Account", names.get(row.accountId)],
            ["Use case", row.useCaseId && titles.get(row.useCaseId)],
            ["Kind", row.kind],
            ["Status", row.status],
            ["Priority", row.priority],
            ["Waiting on", row.waitingOn],
            ["Details", row.description],
          ]),
        };
      }),
      ...recent.map((row): RecordSource => ({
        source_type: "activity",
        url: `/accounts/${row.accountId}?tab=activity`,
        weight: 0,
        text: fields([
          [row.kind, row.summary],
          ["Account", names.get(row.accountId)],
          ["Date", day(row.occurredAt)],
          ["Due", row.dueAt && day(row.dueAt)],
          [
            "Status",
            row.kind === "Follow-up" &&
              (row.completedAt ? `Completed ${day(row.completedAt)}` : "Open"),
          ],
        ]),
      })),
    ];
  });
}
