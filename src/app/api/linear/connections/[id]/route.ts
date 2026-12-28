import type { NextRequest } from "next/server";
import { disconnectLinear } from "@/lib/linear-handlers";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return disconnectLinear(request, (await params).id);
}
