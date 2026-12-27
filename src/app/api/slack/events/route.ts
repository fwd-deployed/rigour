import { after, type NextRequest } from "next/server";
import { postSlackEvent } from "@/lib/slack-handlers";

export function POST(request: NextRequest) {
  return postSlackEvent(request, after);
}
