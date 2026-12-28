import { postLiveQuery } from "@/lib/live/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("live/query", "ai", postLiveQuery);
