import { rateLimited } from "@/lib/rate-limit";
import { postTrackerWebhook } from "@/lib/tracker-handlers";

export const POST = rateLimited("linear/webhook", "webhook", (request) =>
  postTrackerWebhook(request, "linear"),
);
