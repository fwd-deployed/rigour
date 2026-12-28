import { createHash } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { recordAuditEvent } from "./audit";
import { isHostedMode } from "./deployment-mode";
import { getExtensions } from "./extensions/registry";
import {
  findInstallationWorkspace,
  githubApp,
  listInstallations,
  removeInstallation,
  removeRepositoryChunks,
} from "./github-app";
import { findLinearWorkspace } from "./linear-store";
import { readLimited } from "./read-limited";
import { completeLinkedAsks } from "./tracker-store";
import { trackerAdapter } from "./trackers";
import type { TrackerAdapter } from "./trackers/adapter";

const maxWebhookBytes = 1024 * 1024;

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

type InstallationPayload = {
  action?: string;
  installation?: { id?: number };
  repositories_removed?: { full_name: string }[];
};

async function webhookSecret(provider: TrackerAdapter["provider"]) {
  return (await getExtensions().oauth.getConfig(provider))?.signingSecret;
}

// Uninstalling, or deselecting a repository, revokes what was read through it.
function revokeAccess(
  workspaceId: string,
  event: string | null,
  installationId: string,
  { action, repositories_removed = [] }: InstallationPayload,
) {
  return withWorkspaceDb(workspaceId, async () => {
    if (event === "installation" && action === "deleted") {
      for (const installation of await listInstallations())
        if (
          installation.installationId === installationId &&
          (await removeInstallation(installation.id))
        )
          await recordAuditEvent({
            action: "integration.disconnected",
            workspaceId,
            target: installation.id,
            metadata: { provider: "github" },
          });
    } else if (event === "installation_repositories")
      await removeRepositoryChunks(
        installationId,
        repositories_removed.map(({ full_name }) => full_name),
      );
  });
}

// Processed before responding, so a failure returns an error that the provider
// records and can redeliver.
export async function postTrackerWebhook(
  request: NextRequest,
  provider: TrackerAdapter["provider"],
) {
  try {
    const secret = await webhookSecret(provider);
    if (!secret) return json({ error: "Webhook is not configured." }, 503);
    const body = await readLimited(request, maxWebhookBytes);
    if (body === null) return json({ error: "Request is too large." }, 413);
    const adapter = trackerAdapter(provider);
    if (!adapter.verifyWebhook(request.headers, body, secret))
      return json({ error: "Invalid signature." }, 401);
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return json({ error: "Invalid JSON." }, 400);
    }
    const item = adapter.completedItem(request.headers, payload);
    let scope: Parameters<typeof completeLinkedAsks>[3];
    if (provider === "linear") {
      if (item?.externalAccountId) {
        const workspaceId = await findLinearWorkspace(item.externalAccountId);
        if (!workspaceId) return json({ completed: 0 });
        scope = { workspaceId };
      } else if (
        (payload &&
          typeof payload === "object" &&
          "organizationId" in payload) ||
        (process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") !== "self_hosted"
      ) {
        return json({ completed: 0 });
      }
    } else if (await githubApp()) {
      const event = payload as InstallationPayload | null;
      const installationId = event?.installation?.id;
      if (installationId) {
        const workspaceId = await findInstallationWorkspace(
          String(installationId),
        );
        if (!workspaceId) return json({ completed: 0 });
        scope = {
          workspaceId,
          revokeAccess: () =>
            revokeAccess(
              workspaceId,
              request.headers.get("x-github-event"),
              String(installationId),
              event,
            ),
        };
      } else if (isHostedMode()) return json({ completed: 0 });
    }
    const deliveryHeader =
      provider === "linear" ? "linear-delivery" : "x-github-delivery";
    const deliveryId =
      request.headers.get(deliveryHeader) ||
      createHash("sha256").update(body).digest("hex");
    return json({
      completed: await completeLinkedAsks(adapter, item, deliveryId, scope),
    });
  } catch (cause) {
    console.error(
      `${provider} webhook failed.`,
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Could not process the webhook." }, 503);
  }
}
