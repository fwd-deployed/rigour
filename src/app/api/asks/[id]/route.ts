import { after, type NextRequest } from "next/server";
import { patchAsk } from "@/lib/ask-handlers";

export { removeAsk as DELETE } from "@/lib/ask-handlers";

export function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return patchAsk(request, context, after);
}
