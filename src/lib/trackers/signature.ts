import { createHmac, timingSafeEqual } from "node:crypto";

export function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function matchesSignature(
  signature: string | null,
  body: string,
  secret: string,
) {
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(signature ?? "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
