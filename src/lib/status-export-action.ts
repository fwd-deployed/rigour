"use server";

import { getAccount } from "./account-store";
import { isUuid } from "./accounts";
import { listActivities } from "./activity-store";
import { listAsks } from "./ask-store";
import { getUseCase, listUseCases } from "./use-case-store";
import { currentUser } from "./session";
import {
  generateAccountStatusMarkdown,
  generateUseCaseStatusMarkdown,
  recentStatusActivityLimit,
  statusExportFilename,
} from "./status-export";

async function statusHistory(scope: { accountId: string; useCaseId?: string }) {
  const [asks, followUps, recentActivity] = await Promise.all([
    listAsks(scope),
    listActivities({ ...scope, openFollowups: true }),
    listActivities(scope, recentStatusActivityLimit),
  ]);
  return { asks, followUps, recentActivity };
}

export async function loadStatusExport(
  kind: "account" | "useCase",
  id: string,
) {
  if (!(await currentUser()) || typeof id !== "string" || !isUuid(id))
    return null;
  const generatedAt = new Date();
  if (kind === "account") {
    const account = await getAccount(id);
    if (!account) return null;
    const [useCases, history] = await Promise.all([
      listUseCases({ accountId: account.id }),
      statusHistory({ accountId: account.id }),
    ]);
    return {
      markdown: generateAccountStatusMarkdown(
        { account, useCases, ...history },
        generatedAt,
      ),
      filename: statusExportFilename(account.name, generatedAt),
    };
  }
  if (kind !== "useCase") return null;
  const useCase = await getUseCase(id);
  if (!useCase) return null;
  const account = await getAccount(useCase.accountId);
  if (!account) return null;
  const history = await statusHistory({
    accountId: account.id,
    useCaseId: useCase.id,
  });
  return {
    markdown: generateUseCaseStatusMarkdown(
      { account, useCase, ...history },
      generatedAt,
    ),
    filename: statusExportFilename(useCase.title, generatedAt),
  };
}
