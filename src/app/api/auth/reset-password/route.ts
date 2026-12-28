import { resetPassword } from "@/lib/auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("auth/reset-password", "auth", resetPassword);
