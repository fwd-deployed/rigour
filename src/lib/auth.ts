import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "rigour_session";
export const SESSION_TTL = 60 * 60 * 24 * 7;
export const DISABLED_PASSWORD_HASH = "!";

const saltPattern = /^[0-9a-f]{32}$/;
const keyPattern = /^[0-9a-f]{128}$/;
const userIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sessionState = globalThis as typeof globalThis & {
  rigourDevSessionSecret?: string;
};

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

export function getSessionSecret() {
  const configured = process.env.SESSION_SECRET;
  if (configured)
    return Buffer.byteLength(configured) >= 32 ? configured : null;
  if (process.env.NODE_ENV === "production") return null;
  return (sessionState.rigourDevSessionSecret ??=
    randomBytes(32).toString("hex"));
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSessionToken(
  userId: string,
  secret: string,
  now = Date.now(),
) {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, exp: Math.floor(now / 1000) + SESSION_TTL }),
  ).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(
  token: string,
  secret: string,
  now = Date.now(),
) {
  const parts = token.split(".");
  const [payload, signature] = parts;
  if (
    parts.length !== 2 ||
    !/^[\w-]{1,256}$/.test(payload) ||
    !/^[\w-]{43}$/.test(signature)
  )
    return null;
  if (
    !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload, secret)))
  )
    return null;

  try {
    const { sub, exp } = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    );
    return typeof sub === "string" &&
      userIdPattern.test(sub) &&
      Number.isSafeInteger(exp) &&
      exp > Math.floor(now / 1000)
      ? sub
      : null;
  } catch {
    return null;
  }
}
