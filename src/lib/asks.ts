import type { Ask } from "@/db/schema";

export const askKinds = [
  "Delivery Task",
  "Blocker",
  "Product Feedback",
  "Integration Promise",
] as const satisfies readonly Ask["kind"][];
export const askStatuses = [
  "Open",
  "In Progress",
  "Blocked",
  "Done",
  "Won't Do",
] as const satisfies readonly Ask["status"][];
export const askWaitingOnOptions = [
  "FDE",
  "Customer",
  "Core Product",
] as const satisfies readonly Ask["waitingOn"][];
export const askPriorities = [
  "P0",
  "P1",
  "P2",
] as const satisfies readonly Ask["priority"][];

export type AskFields = Omit<
  Ask,
  "id" | "workspaceId" | "createdAt" | "updatedAt"
>;
export type AskChanges = Partial<Omit<AskFields, "accountId">>;
export type AskFilters = Partial<
  Pick<AskFields, "accountId" | "useCaseId" | "kind" | "status" | "waitingOn">
>;

export function askFormFields(form: FormData, initial?: AskFields) {
  return Object.fromEntries(
    [...form].flatMap(([key, value]) => {
      if (typeof value !== "string") return [];
      const previous = initial?.[key as keyof AskFields];
      const initialText = Array.isArray(previous)
        ? previous.join(", ")
        : (previous ?? "").replace(/\r\n?/g, "\n");
      if (initial && value === initialText) return [];
      return [
        [
          key,
          key === "tags"
            ? value
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean)
            : value,
        ],
      ];
    }),
  );
}
