import { after, type NextRequest } from "next/server";
import { postSlackSync } from "@/lib/slack-handlers";

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postSlackSync(request, context, after);
}
