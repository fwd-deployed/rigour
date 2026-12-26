import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  hashPassword,
  readSessionToken,
  SESSION_TTL,
  verifyPassword,
} from "./auth";

const id = "7269676f-7572-4000-8000-000000000001";
const secret = "test-only session key with 32 bytes";
const now = Date.UTC(2026, 7, 1);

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

describe("session tokens", () => {
  it("allows a valid session until it expires", () => {
    const token = createSessionToken(id, secret, now);
    expect(readSessionToken(token, secret, now)).toBe(id);
    expect(readSessionToken(token, secret, now + SESSION_TTL * 1000 - 1)).toBe(
      id,
    );
    expect(
      readSessionToken(token, secret, now + SESSION_TTL * 1000),
    ).toBeNull();
  });

  it("rejects invalid, tampered or incorrectly signed tokens", () => {
    const token = createSessionToken(id, secret, now);
    const tampered = (token[0] === "a" ? "b" : "a") + token.slice(1);
    expect(readSessionToken(tampered, secret, now)).toBeNull();
    expect(readSessionToken(token, "other key", now)).toBeNull();
    expect(readSessionToken("", secret, now)).toBeNull();
    expect(
      readSessionToken(
        createSessionToken("not-an-id", secret, now),
        secret,
        now,
      ),
    ).toBeNull();
  });
});
