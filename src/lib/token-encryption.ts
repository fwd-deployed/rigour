import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const options = { authTagLength: 16 };

function encryptionKey() {
  const configured = process.env.INTEGRATION_ENCRYPTION_KEY ?? "";
  if (!/^[0-9a-f]{64}$/i.test(configured))
    throw new Error("INTEGRATION_ENCRYPTION_KEY must be 64 hex characters");
  return Buffer.from(configured, "hex");
}

export function encryptToken(token: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, encryptionKey(), iv, options);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    ...[iv, cipher.getAuthTag(), encrypted].map((part) =>
      part.toString("base64url"),
    ),
  ].join(":");
}

export function decryptToken(stored: string, context: string) {
  const [version, ...parts] = stored.split(":");
  if (version !== "v1" || parts.length !== 3)
    throw new Error("Unsupported encrypted token");
  const [iv, tag, encrypted] = parts.map((part) =>
    Buffer.from(part, "base64url"),
  );
  const decipher = createDecipheriv(algorithm, encryptionKey(), iv, options);
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8",
  );
}
