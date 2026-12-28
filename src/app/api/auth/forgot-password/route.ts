import { forgotPassword } from "@/lib/auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("auth/forgot-password", "auth", forgotPassword);
