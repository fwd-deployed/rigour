import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "./token-encryption";

afterEach(() => vi.unstubAllEnvs());

describe("integration token encryption", () => {
  it("round-trips without storing plaintext", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    const first = encryptToken("secret-token", "slack");
    expect(first).not.toContain("secret-token");
    expect(encryptToken("secret-token", "slack")).not.toBe(first);
    expect(decryptToken(first, "slack")).toBe("secret-token");
  });

  it("rejects the wrong context, key, or a truncated tag", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
    const stored = encryptToken("secret-token", "slack");
    expect(() => decryptToken(stored, "github")).toThrow();
    const [version, iv, tag, data] = stored.split(":");
    expect(() =>
      decryptToken([version, iv, tag.slice(0, 6), data].join(":"), "slack"),
    ).toThrow();
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "cd".repeat(32));
    expect(() => decryptToken(stored, "slack")).toThrow();
  });

  it("requires a 32-byte hex key", () => {
    for (const key of ["", "short", "zz".repeat(32)]) {
      vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", key);
      expect(() => encryptToken("secret-token", "slack")).toThrow(
        "INTEGRATION_ENCRYPTION_KEY",
      );
    }
  });
});
