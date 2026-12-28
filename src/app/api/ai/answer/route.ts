import { postAnswer } from "@/lib/ai/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("ai/answer", "ai", postAnswer);
