import { postCloseout } from "@/lib/closeouts/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("live/closeouts", "ai", postCloseout);
