import { postMcp } from "@/lib/mcp/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const POST = rateLimited("mcp", "mcp", postMcp);

export const dynamic = "force-dynamic";
