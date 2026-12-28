import { rateLimited } from "@/lib/rate-limit";
import { postSlackEvent } from "@/lib/slack-handlers";

export const POST = rateLimited("slack/events", "webhook", postSlackEvent);
