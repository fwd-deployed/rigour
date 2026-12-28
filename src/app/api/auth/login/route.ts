import { login } from "@/lib/auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("auth/login", "auth", login);
