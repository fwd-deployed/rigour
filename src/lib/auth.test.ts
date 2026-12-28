import { describe, expect, it } from "vitest";
import {
  createOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  isOpaqueToken,
  verifyPassword,
} from "./auth";

describe("password hashes", () => {
  it("uses a unique 16-byte salt and verifies the password", async () => {
    const [a, b] = await Promise.all([
      hashPassword("demo passphrase"),
      hashPassword("demo passphrase"),
    ]);
    expect(a).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(a.split(":")[1]).not.toBe(b.split(":")[1]);
    expect(await verifyPassword("demo passphrase", a)).toBe(true);
    expect(await verifyPassword("wrong passphrase", a)).toBe(false);
  });

  it("rejects disabled and malformed credentials", async () => {
    const invalid = ["!", "", "scrypt:invalid:short"];
    const results = await Promise.all(
      invalid.map((hash) => verifyPassword("demo passphrase", hash)),
    );
    expect(results).toEqual([false, false, false]);
  });
});

describe("opaque tokens", () => {
  it("generates unique 32-byte tokens and stores a stable SHA-256 digest", () => {
    const token = createOpaqueToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(isOpaqueToken(token)).toBe(true);
    expect(createOpaqueToken()).not.toBe(token);
    expect(hashOpaqueToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOpaqueToken(token)).toBe(hashOpaqueToken(token));
    expect(hashOpaqueToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("rejects empty, malformed, and legacy signed tokens", () => {
    expect(isOpaqueToken("")).toBe(false);
    expect(isOpaqueToken("!".repeat(43))).toBe(false);
    expect(isOpaqueToken(`payload.${createOpaqueToken()}`)).toBe(false);
  });
});
