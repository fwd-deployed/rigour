import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { searchWorkspace } from "@/lib/search-store";
import { resolveSession } from "@/lib/session";

function json(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  try {
    const user = await resolveSession(
      request.cookies.get(SESSION_COOKIE)?.value,
    );
    if (!user) return json({ error: "Sign in to continue." }, 401);
    const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (query.length > 200 || query.includes("\0")) {
      return json({ error: "Enter a search of at most 200 characters." }, 400);
    }
    return json(await searchWorkspace(query));
  } catch {
    return json({ error: "Search is unavailable. Try again shortly." }, 503);
  }
}
