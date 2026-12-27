import type { NextRequest } from "next/server";

// Webhook routes are public, so stop reading before the signature check can be
// used to exhaust memory.
export async function readLimited(request: NextRequest, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
