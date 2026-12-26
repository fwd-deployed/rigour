"use server";

import { getAccount } from "./account-store";
import { isUuid } from "./accounts";
import { listActivities } from "./activity-store";
import { listAsks } from "./ask-store";
import { getDeployment, listDeployments } from "./deployment-store";
import { currentUser } from "./session";
import {
  generateAccountStatusMarkdown,
  generateDeploymentStatusMarkdown,
  recentStatusActivityLimit,
  statusExportFilename,
} from "./status-export";

async function statusHistory(scope: {
  accountId: string;
  deploymentId?: string;
}) {
  const [asks, followUps, recentActivity] = await Promise.all([
    listAsks(scope),
    listActivities({ ...scope, openFollowups: true }),
    listActivities(scope, recentStatusActivityLimit),
  ]);
  return { asks, followUps, recentActivity };
}

export async function loadStatusExport(
  kind: "account" | "deployment",
  id: string,
) {
  if (!(await currentUser()) || typeof id !== "string" || !isUuid(id))
    return null;
  const generatedAt = new Date();
  if (kind === "account") {
    const account = await getAccount(id);
    if (!account) return null;
    const [deployments, history] = await Promise.all([
      listDeployments({ accountId: account.id }),
      statusHistory({ accountId: account.id }),
    ]);
    return {
      markdown: generateAccountStatusMarkdown(
        { account, deployments, ...history },
        generatedAt,
      ),
      filename: statusExportFilename(account.name, generatedAt),
    };
  }
  if (kind !== "deployment") return null;
  const deployment = await getDeployment(id);
  if (!deployment) return null;
  const account = await getAccount(deployment.accountId);
  if (!account) return null;
  const history = await statusHistory({
    accountId: account.id,
    deploymentId: deployment.id,
  });
  return {
    markdown: generateDeploymentStatusMarkdown(
      { account, deployment, ...history },
      generatedAt,
    ),
    filename: statusExportFilename(deployment.title, generatedAt),
  };
}
