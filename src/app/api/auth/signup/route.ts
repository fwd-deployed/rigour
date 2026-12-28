import { signup } from "@/lib/auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("auth/signup", "auth", signup);
