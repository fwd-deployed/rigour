import { createHash } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { readLimited } from "./read-limited";
import { completeLinkedAsks } from "./tracker-store";
import { trackerAdapter, trackerWebhookSecrets } from "./trackers";
import type { TrackerAdapter } from "./trackers/adapter";

const maxWebhookBytes = 1024 * 1024;

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// Processed before responding, so a failure returns an error that the provider
// records and can redeliver.
export async function postTrackerWebhook(
  request: NextRequest,
  provider: TrackerAdapter["provider"],
) {
  const secret = process.env[trackerWebhookSecrets[provider]];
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
  const deliveryHeader =
    provider === "linear" ? "linear-delivery" : "x-github-delivery";
  const deliveryId =
    request.headers.get(deliveryHeader) ||
    createHash("sha256").update(body).digest("hex");
  try {
    return json({
      completed: await completeLinkedAsks(adapter, item, deliveryId),
    });
  } catch (cause) {
    console.error(
      `${provider} webhook failed.`,
      cause instanceof Error ? cause.message : "",
    );
    return json({ error: "Could not process the webhook." }, 503);
  }
}
