import { type NextRequest, NextResponse } from "next/server";
import { searchWorkspace } from "@/lib/search-store";
import { requireWorkspaceRole } from "@/lib/rbac";

function json(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireWorkspaceRole(request, "viewer");
    if (!auth.ok) return auth.response;
    const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (query.length > 200 || query.includes("\0")) {
      return json({ error: "Enter a search of at most 200 characters." }, 400);
    }
    return json(await searchWorkspace(query));
  } catch {
    return json({ error: "Search is unavailable. Try again shortly." }, 503);
  }
}
