import {
  createHash,
  createPublicKey,
  type JsonWebKey,
  verify,
} from "node:crypto";
import { getExtensions } from "./extensions/registry";

// Sign-in only. Google Calendar access has its own credentials and scopes.

export type GoogleSignInConfig = { clientId: string; clientSecret: string };

export type GoogleProfile = {
  subject: string;
  email: string;
  name: string;
  /** Whether Google controls the address, so it proves who owns it today. */
  authoritative: boolean;
};

type Flow = { state: string; nonce: string; verifier: string };

export async function googleSignInConfig(): Promise<GoogleSignInConfig | null> {
  const config = await getExtensions().oauth.getConfig("google_signin");
  const { clientId, clientSecret } = config ?? {};
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function endpoints() {
  // Points at a local mock provider in tests.
  const mock = process.env.GOOGLE_SIGNIN_BASE_URL?.replace(/\/+$/, "");
  return mock
    ? {
        issuers: [mock],
        authorization: `${mock}/o/oauth2/v2/auth`,
        token: `${mock}/token`,
        keys: `${mock}/oauth2/v3/certs`,
      }
    : {
        issuers: ["https://accounts.google.com", "accounts.google.com"],
        authorization: "https://accounts.google.com/o/oauth2/v2/auth",
        token: "https://oauth2.googleapis.com/token",
        keys: "https://www.googleapis.com/oauth2/v3/certs",
      };
}

export function authorizationUrl(
  { clientId }: GoogleSignInConfig,
  redirectUri: string,
  { state, nonce, verifier }: Flow,
) {
  const url = new URL(endpoints().authorization);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.href;
}

async function getJson(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google returned ${response.status}.`);
  return (await response.json()) as Record<string, unknown>;
}

function decodeSegment(segment: string) {
  return JSON.parse(Buffer.from(segment, "base64url").toString()) as Record<
    string,
    unknown
  >;
}

async function verifyIdToken(
  idToken: string,
  clientId: string,
  nonce: string,
): Promise<GoogleProfile> {
  const [header, payload, signature, ...rest] = idToken.split(".");
  if (!header || !payload || !signature || rest.length)
    throw new Error("Malformed ID token.");
  const { alg, kid } = decodeSegment(header);
  if (alg !== "RS256") throw new Error("Unexpected ID token algorithm.");
  const { keys } = (await getJson(endpoints().keys)) as {
    keys?: (JsonWebKey & { kid?: string })[];
  };
  const jwk = keys?.find((key) => key.kid === kid);
  if (
    !jwk ||
    !verify(
      "RSA-SHA256",
      Buffer.from(`${header}.${payload}`),
      createPublicKey({ key: jwk, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    )
  )
    throw new Error("Invalid ID token signature.");

  const claims = decodeSegment(payload);
  const audiences = [claims.aud].flat();
  if (
    !endpoints().issuers.includes(claims.iss as string) ||
    !audiences.includes(clientId) ||
    (audiences.length > 1 && claims.azp !== clientId) ||
    typeof claims.exp !== "number" ||
    claims.exp * 1000 <= Date.now() ||
    claims.nonce !== nonce ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    typeof claims.email !== "string"
  )
    throw new Error("Invalid ID token claims.");

  const email = claims.email.trim().toLowerCase();
  const name =
    (typeof claims.name === "string" &&
      claims.name.replaceAll("\0", "").trim()) ||
    email.split("@")[0];
  return {
    subject: claims.sub,
    email,
    name: name.slice(0, 100),
    authoritative:
      claims.email_verified === true &&
      (email.endsWith("@gmail.com") ||
        (typeof claims.hd === "string" && !!claims.hd)),
  };
}

export async function exchangeCode(
  { clientId, clientSecret }: GoogleSignInConfig,
  redirectUri: string,
  code: string,
  { nonce, verifier }: Flow,
) {
  const tokens = await getJson(endpoints().token, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  if (typeof tokens.id_token !== "string")
    throw new Error("Google did not return an ID token.");
  return verifyIdToken(tokens.id_token, clientId, nonce);
}
