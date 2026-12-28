import type { NextRequest } from "next/server";
import { deleteCalendarConnection } from "@/lib/calendar/handlers";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return deleteCalendarConnection(request, (await params).id);
}
