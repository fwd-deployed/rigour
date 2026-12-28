import { after, type NextRequest } from "next/server";
import { getSettings, putSettings } from "@/lib/ai/handlers";

export { getSettings as GET };

export function PUT(request: NextRequest) {
  return putSettings(request, after);
}
