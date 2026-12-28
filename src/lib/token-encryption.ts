import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const options = { authTagLength: 16 };

function legacyKey() {
  const configured = process.env.INTEGRATION_ENCRYPTION_KEY ?? "";
  if (!/^[0-9a-f]{64}$/i.test(configured))
    throw new Error("INTEGRATION_ENCRYPTION_KEY must be 64 hex characters");
  return Buffer.from(configured, "hex");
}

function keyring() {
  const configured = process.env.INTEGRATION_ENCRYPTION_KEYS;
  const activeId = process.env.INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID;
  if (!configured) {
    if (activeId)
      throw new Error(
        "Set INTEGRATION_ENCRYPTION_KEYS before selecting an active key",
      );
    return null;
  }
  const keys = new Map<string, Buffer>();
  for (const entry of configured.split(",")) {
    const [id, key, extra] = entry.trim().split(":");
    if (
      !/^[A-Za-z0-9_-]+$/.test(id) ||
      !/^[0-9a-f]{64}$/i.test(key ?? "") ||
      extra !== undefined ||
      keys.has(id)
    )
      throw new Error(
        "INTEGRATION_ENCRYPTION_KEYS must contain unique key IDs with 64 hex characters per key",
      );
    keys.set(id, Buffer.from(key, "hex"));
  }
  return { keys, activeId: activeId || keys.keys().next().value! };
}

export function getActiveTokenKeyId() {
  const ring = keyring();
  if (!ring) return null;
  if (!ring.keys.has(ring.activeId))
    throw new Error(
      "INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID is not in the keyring",
    );
  return ring.activeId;
}

export function hasTokenEncryptionConfig() {
  return Boolean(
    process.env.INTEGRATION_ENCRYPTION_KEYS ||
    process.env.INTEGRATION_ENCRYPTION_KEY,
  );
}

function parseToken(stored: string) {
  const [version, ...parts] = stored.split(":");
  if (version !== "v1" || (parts.length !== 3 && parts.length !== 4))
    throw new Error("Unsupported encrypted token");
  const id = parts.length === 4 ? parts.shift()! : null;
  if (id !== null && !/^[A-Za-z0-9_-]+$/.test(id))
    throw new Error("Invalid encrypted token key ID");
  return { id, parts };
}

function tokenAad(id: string | null, context: string) {
  return Buffer.from(id === null ? context : JSON.stringify([id, context]));
}

export function encryptToken(token: string, context: string) {
  const ring = keyring();
  const id = ring?.activeId ?? null;
  const key = ring ? ring.keys.get(ring.activeId) : legacyKey();
  if (!key)
    throw new Error(
      "INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID is not in the keyring",
    );
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, key, iv, options);
  cipher.setAAD(tokenAad(id, context));
  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    ...(id === null ? [] : [id]),
    ...[iv, cipher.getAuthTag(), encrypted].map((part) =>
      part.toString("base64url"),
    ),
  ].join(":");
}

export function decryptToken(stored: string, context: string) {
  const { id, parts } = parseToken(stored);
  const key = id === null ? legacyKey() : keyring()?.keys.get(id);
  if (!key) throw new Error("Encrypted token key is not in the keyring");
  const [iv, tag, encrypted] = parts.map((part) =>
    Buffer.from(part, "base64url"),
  );
  const decipher = createDecipheriv(algorithm, key, iv, options);
  decipher.setAAD(tokenAad(id, context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8",
  );
}

export function getTokenKeyId(stored: string) {
  return parseToken(stored).id;
}

export function reencryptToken(stored: string, context: string) {
  return encryptToken(decryptToken(stored, context), context);
}
