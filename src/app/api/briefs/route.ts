import { postBrief } from "@/lib/briefs/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("briefs", "ai", postBrief);
