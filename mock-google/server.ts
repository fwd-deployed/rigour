import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";

/** A local stand-in for Google's OpenID Connect endpoints. */
export function createGoogleMock({
  clientId,
  clientSecret,
}: {
  clientId: string;
  clientSecret: string;
}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const kid = "mock-key";
  const grants = new Map<string, URLSearchParams>();
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");

  function idToken(issuer: string, grant: URLSearchParams) {
    const email = grant.get("email") ?? "";
    const domain = email.split("@")[1];
    const now = Math.floor(Date.now() / 1000);
    const body = `${encode({ alg: "RS256", kid })}.${encode({
      iss: issuer,
      aud: clientId,
      sub: grant.get("sub") || `mock-${email.toLowerCase()}`,
      email,
      email_verified: true,
      hd: domain === "gmail.com" ? undefined : domain,
      name: grant.get("name") || undefined,
      nonce: grant.get("nonce"),
      iat: now,
      exp: now + 300,
      // Lets tests send claims that Rigour must refuse.
      ...JSON.parse(grant.get("claims") || "{}"),
    })}`;
    const signature = sign("RSA-SHA256", Buffer.from(body), privateKey);
    return `${body}.${signature.toString("base64url")}`;
  }

  async function form(request: IncomingMessage) {
    let body = "";
    for await (const chunk of request) body += chunk;
    return new URLSearchParams(body);
  }

  const escape = (value: string) =>
    value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

  return createServer(async (request, response) => {
    const issuer = `http://${request.headers.host}`;
    const url = new URL(request.url ?? "/", issuer);
    const json = (status: number, body: object) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };

    if (url.pathname === "/o/oauth2/v2/auth") {
      const hidden = [...url.searchParams]
        .map(
          ([name, value]) =>
            `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`,
        )
        .join("");
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><title>Mock Google</title><h1>Mock Google sign-in</h1><form action="/approve">${hidden}<p><label>Google email <input name="email" type="email" required></label></p><p><label>Google name <input name="name"></label></p><button>Continue</button></form>`,
      );
      return;
    }
    if (url.pathname === "/approve") {
      const redirectUri = url.searchParams.get("redirect_uri");
      if (url.searchParams.get("client_id") !== clientId || !redirectUri)
        return json(400, { error: "invalid_request" });
      const code = randomBytes(16).toString("hex");
      grants.set(code, url.searchParams);
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      target.searchParams.set("state", url.searchParams.get("state") ?? "");
      response.writeHead(303, { Location: target.href });
      response.end();
      return;
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const body = await form(request);
      const code = body.get("code") ?? "";
      const grant = grants.get(code);
      grants.delete(code);
      const challenge = createHash("sha256")
        .update(body.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        !grant ||
        body.get("grant_type") !== "authorization_code" ||
        body.get("client_id") !== clientId ||
        body.get("client_secret") !== clientSecret ||
        body.get("redirect_uri") !== grant.get("redirect_uri") ||
        challenge !== grant.get("code_challenge")
      )
        return json(400, { error: "invalid_grant" });
      return json(200, { id_token: idToken(issuer, grant) });
    }
    if (url.pathname === "/oauth2/v3/certs")
      return json(200, {
        keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "RS256" }],
      });
    json(404, { error: "not_found" });
  });
}
