import { exchangeDesktopAuth } from "@/lib/desktop-auth-handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited(
  "auth/desktop/exchange",
  "auth",
  exchangeDesktopAuth,
);
