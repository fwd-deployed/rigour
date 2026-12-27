import type { NextRequest } from "next/server";
import { postTrackerWebhook } from "@/lib/tracker-handlers";

export function POST(request: NextRequest) {
  return postTrackerWebhook(request, "github");
}
