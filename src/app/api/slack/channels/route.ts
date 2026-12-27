import { after, type NextRequest } from "next/server";
import { postSlackChannel } from "@/lib/slack-handlers";

export function POST(request: NextRequest) {
  return postSlackChannel(request, after);
}
