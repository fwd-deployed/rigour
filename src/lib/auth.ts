import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "rigour_session";
export const SESSION_TTL = 60 * 60 * 24 * 7;
export const DISABLED_PASSWORD_HASH = "!";
/** An enabled account that has no password, such as one created with Google. */
export const NO_PASSWORD_HASH = "none";

const saltPattern = /^[0-9a-f]{32}$/;
const keyPattern = /^[0-9a-f]{128}$/;

function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const parts = stored.split(":");
  const [algorithm, salt, hash] = parts;
  const valid =
    parts.length === 3 &&
    algorithm === "scrypt" &&
    saltPattern.test(salt) &&
    keyPattern.test(hash);
  const candidate = await deriveKey(
    password,
    valid ? Buffer.from(salt, "hex") : Buffer.alloc(16),
  );
  return (
    timingSafeEqual(
      candidate,
      valid ? Buffer.from(hash, "hex") : Buffer.alloc(64),
    ) && valid
  );
}

export function createOpaqueToken() {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isOpaqueToken(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
