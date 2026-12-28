import { resendVerification } from "@/lib/auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited(
  "auth/resend-verification",
  "auth",
  resendVerification,
);
