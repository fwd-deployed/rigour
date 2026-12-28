import { type NextRequest, NextResponse } from "next/server";
import { authenticated } from "@/lib/ai/handlers";
import { setIndexApprovedCloseouts } from "@/lib/closeouts/settings";

export function PUT(request: NextRequest) {
  return authenticated(
    request,
    "admin",
    "Closeout settings could not be saved.",
    async ({ indexApprovedCloseouts }, user) => {
      const headers = { "Cache-Control": "no-store" };
      if (typeof indexApprovedCloseouts !== "boolean")
        return NextResponse.json(
          { error: "Choose whether to index approved call summaries." },
          { status: 400, headers },
        );
      await setIndexApprovedCloseouts(user.workspaceId, indexApprovedCloseouts);
      return NextResponse.json({ indexApprovedCloseouts }, { headers });
    },
  );
}
