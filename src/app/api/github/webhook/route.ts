import { rateLimited } from "@/lib/rate-limit";
import { postTrackerWebhook } from "@/lib/tracker-handlers";

export const POST = rateLimited("github/webhook", "webhook", (request) =>
  postTrackerWebhook(request, "github"),
);
