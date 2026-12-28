import { inArray, isNull } from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import { accounts, useCases } from "@/db/schema";
import { activityKinds } from "../activities";
import { parseActivityCreate } from "../activity-validation";
import type { Tool, ToolCall } from "../ai/llm";
import { askKinds, askPriorities, askWaitingOnOptions } from "../asks";
import type { ResolvedScope } from "./records";
import type { Draft, Option } from "./types";

const verbs = "create|add|log|draft|file|raise|record|schedule|propose|make";
const imperative = new RegExp(
  `^\\W*(?:(?:please|can you|could you|let'?s|i need to|i want to)\\s+)*(?:${verbs.replace("draft|", "")}|track|remind|note|save|capture|follow[- ]?up)\\b`,
  "i",
);
const namesRecord = new RegExp(
  `\\bremind me\\b|\\bopen\\s+an?\\s+(?:[\\w-]+\\s+){0,2}?(?:ask|blocker|task)\\b|\\b(?:${verbs})\\s+(?:an?\\s+|this\\s+|that\\s+)?(?:[\\w-]+\\s+){0,2}?(?:ask|follow[- ]?up|activity|note|blocker|task|reminder|milestone|decision)\\b`,
  "i",
);
// "Did anyone create an ask?" names a record without asking for one.
const question =
  /^\W*(?:(?:did|does|has|have|is|are|was|were|who|what|which|why|how)\b|(?:do|when|where|any(?:one|body)?)\b.*\?\s*$)/i;

// Small models call tools even to answer a question, so tools are offered only
// when the message asks for a record.
export const wantsDraft = (message: string) =>
  message
    .split(/(?<=[.!?])\s+|\n+/)
    .some(
      (sentence) =>
        !question.test(sentence) &&
        (imperative.test(sentence) || namesRecord.test(sentence)),
    );

const text = (description: string) => ({ type: "string", description });
const choice = (values: readonly string[]) => ({
  type: "string",
  enum: values,
});
const object = (properties: object, required: string[]) => ({
  type: "object",
  properties,
  required,
});
const target = {
  account: text("Account name, only if the user named one"),
  use_case: text("Use case title, only if the user named one"),
};
const loggedKinds = activityKinds.filter((kind) => kind !== "Follow-up");

export const tools: Tool[] = [
  {
    name: "propose_ask",
    description:
      "Draft a new Ask (task, blocker, feedback, or promise) for the user to approve.",
    parameters: object(
      {
        title: text("Short title, at most 120 characters"),
        description: text("Details the user gave; omit if none"),
        kind: {
          ...choice(askKinds),
          description: "Delivery Task unless the user says otherwise",
        },
        priority: choice(askPriorities),
        waiting_on: {
          ...choice(askWaitingOnOptions),
          description: "FDE unless the user says otherwise",
        },
        ...target,
      },
      ["title"],
    ),
  },
  {
    name: "propose_follow_up",
    description: "Draft a follow-up reminder for the user to approve.",
    parameters: object(
      {
        summary: text("What to follow up on"),
        due_date: text("Due date as YYYY-MM-DD, only if the user gave one"),
        ...target,
      },
      ["summary"],
    ),
  },
  {
    name: "propose_activity",
    description:
      "Draft a log entry for something that happened, for the user to approve.",
    parameters: object(
      {
        summary: text("What happened"),
        kind: choice(loggedKinds),
        ...target,
      },
      ["summary"],
    ),
  },
];

const string = (value: unknown, max: number) =>
  typeof value === "string"
    ? value.replaceAll("\0", "").trim().slice(0, max)
    : "";

const member = <T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
) =>
  options.find(
    (option) => option.toLowerCase() === string(value, 40).toLowerCase(),
  ) ?? fallback;

function date(value: unknown) {
  const day = string(value, 10);
  try {
    parseActivityCreate({
      accountId: "00000000-0000-0000-0000-000000000000",
      kind: "Follow-up",
      summary: "date",
      dueAt: day,
    });
    return day;
  } catch {
    return null;
  }
}

const matching = <T>(items: T[], name: (item: T) => string, value: string) => {
  const wanted = value.toLowerCase();
  if (!wanted) return undefined;
  const exact = items.find((item) => name(item).toLowerCase() === wanted);
  if (exact) return exact;
  const partial = items.filter((item) =>
    name(item).toLowerCase().includes(wanted),
  );
  return partial.length === 1 ? partial[0] : undefined;
};

/** Turns tool calls into drafts. Nothing is written here. */
export async function toDrafts(
  calls: ToolCall[],
  scope: ResolvedScope,
  question: string,
): Promise<Draft[]> {
  if (!calls.length) return [];
  return withActiveWorkspaceDb(async (db) => {
    const active: Option[] = await db
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(isNull(accounts.archivedAt))
      .orderBy(accounts.name);
    const mentioned = active.filter(({ name }) =>
      question.toLowerCase().includes(name.toLowerCase()),
    );

    const allProjects = await db
      .select({
        id: useCases.id,
        accountId: useCases.accountId,
        title: useCases.title,
        deploymentId: useCases.deploymentId,
      })
      .from(useCases)
      .where(
        inArray(
          useCases.accountId,
          active.map(({ id }) => id),
        ),
      );

    const drafts: Draft[] = [];
    for (const { name, input } of calls.slice(0, 3)) {
      if (!input || typeof input !== "object") continue;
      const args = input as Record<string, unknown>;
      const wantedUseCase = string(args.use_case, 200);
      let account = scope.accountId
        ? active.find(({ id }) => id === scope.accountId)
        : (matching(active, (item) => item.name, string(args.account, 200)) ??
          (mentioned.length === 1 ? mentioned[0] : undefined));
      // A use case title that is unique in the workspace identifies its account.
      if (!account) {
        const owner = matching(
          allProjects,
          (item) => item.title,
          wantedUseCase,
        );
        account = active.find(({ id }) => id === owner?.accountId);
      }
      const projects = allProjects.filter(
        (item) => item.accountId === account?.id,
      );
      const deployed = projects.filter(
        (item) =>
          scope.deploymentId && item.deploymentId === scope.deploymentId,
      );
      const useCase = scope.useCaseId
        ? projects.find(({ id }) => id === scope.useCaseId)
        : (matching(projects, (item) => item.title, wantedUseCase) ??
          (deployed.length === 1 ? deployed[0] : undefined));
      const base = {
        accountId: account?.id ?? null,
        useCaseId: useCase?.id ?? null,
      };
      const shown = {
        accountName: account?.name ?? null,
        useCaseTitle: useCase?.title ?? null,
        ...(!account && { accountOptions: active }),
      };

      if (name === "propose_ask") {
        const title = string(args.title, 120);
        if (!title) continue;
        drafts.push({
          type: "ask",
          ...shown,
          body: {
            ...base,
            title,
            description: string(args.description, 20000) || null,
            kind: member(args.kind, askKinds, "Delivery Task"),
            priority: member(args.priority, askPriorities, "P2"),
            waitingOn: member(args.waiting_on, askWaitingOnOptions, "FDE"),
            status: "Open",
          },
        });
      } else if (name === "propose_follow_up" || name === "propose_activity") {
        const summary = string(args.summary, 20000);
        if (!summary) continue;
        const followUp = name === "propose_follow_up";
        drafts.push({
          type: "activity",
          ...shown,
          body: {
            ...base,
            summary,
            kind: followUp
              ? "Follow-up"
              : member(args.kind, loggedKinds, "Note"),
            ...(followUp && { dueAt: date(args.due_date) }),
          },
        });
      }
    }
    return drafts;
  });
}
