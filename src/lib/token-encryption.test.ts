import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptToken,
  encryptToken,
  getTokenKeyId,
  reencryptToken,
} from "./token-encryption";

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

it("reads legacy ciphertext and rotates it to the selected keyring key", () => {
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "ab".repeat(32));
  const legacy = encryptToken("secret-token", "slack");
  expect(getTokenKeyId(legacy)).toBeNull();
  vi.stubEnv(
    "INTEGRATION_ENCRYPTION_KEYS",
    `old:${"ab".repeat(32)},new:${"cd".repeat(32)}`,
  );
  const old = encryptToken("secret-token", "slack");
  expect(getTokenKeyId(old)).toBe("old");
  expect(decryptToken(legacy, "slack")).toBe("secret-token");
  vi.stubEnv("INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID", "new");
  for (const value of [old, legacy]) {
    const rotated = reencryptToken(value, "slack");
    expect(rotated.split(":")).toHaveLength(5);
    expect(getTokenKeyId(rotated)).toBe("new");
    expect(decryptToken(rotated, "slack")).toBe("secret-token");
    expect(() => decryptToken(rotated, "linear")).toThrow();
  }
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", `new:${"cd".repeat(32)}`);
  expect(() => decryptToken(old, "slack")).toThrow("not in the keyring");
  vi.unstubAllEnvs();
});

it("rejects an unknown active key and duplicate key IDs", () => {
  const entry = `known:${"ab".repeat(32)}`;
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", entry);
  vi.stubEnv("INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID", "unknown");
  expect(() => encryptToken("", "test")).toThrow("ACTIVE_KEY_ID");
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEYS", `${entry},${entry}`);
  expect(() => encryptToken("", "test")).toThrow("unique key IDs");
  vi.unstubAllEnvs();
});
