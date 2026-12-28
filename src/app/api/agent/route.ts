import { getAgentScope, postAgentMessage } from "@/lib/agent/handlers";
import { rateLimited } from "@/lib/rate-limit";

export const GET = rateLimited("agent:scope", "ai", getAgentScope);
export const POST = rateLimited("agent", "ai", postAgentMessage);
