import { createVerify, generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

export const mockApp = {
  appId: "12345",
  appSlug: "rigour-test",
  privateKey,
  clientId: "Iv1.mock",
  clientSecret: "mock-client-secret",
};

export type MockInstallation = {
  id: number;
  account: { id: number; login: string; type: "Organization" | "User" };
  /** Repository full name to its files. */
  repos: Record<string, Record<string, string>>;
};

export type MockUser = { id: number; orgAdmin: string[]; installs: number[] };

function isAppJwt(token: string) {
  const [header, payload, signature] = token.split(".");
  if (!signature) return false;
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  const now = Date.now() / 1000;
  return (
    claims.iss === mockApp.appId &&
    claims.iat <= now &&
    claims.exp > now &&
    claims.exp - claims.iat <= 600 &&
    createVerify("RSA-SHA256")
      .update(`${header}.${payload}`)
      .verify(publicKey, signature, "base64url")
  );
}

/**
 * An in-process GitHub for a GitHub App: a `fetch` that enforces app JWTs and
 * the repository and permission limits of installation tokens.
 */
export function createMockGitHubApp(
  installations: MockInstallation[],
  /** Users by the OAuth code that signs them in. */
  users: Record<string, MockUser> = {},
) {
  const issued = new Map<
    string,
    {
      installation: MockInstallation;
      repos: string[];
      permissions: Record<string, string>;
    }
  >();
  const comments: { repo: string; number: string; body: string }[] = [];
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status });
  const missing = () => reply({ message: "Not Found" }, 404);
  const owner = (repo: string) =>
    installations.find((item) => Object.hasOwn(item.repos, repo));

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const token =
      new Headers(init?.headers).get("authorization")?.split(" ")[1] ?? "";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const path = url.pathname;
    let match: RegExpMatchArray | null;

    if (url.hostname === "github.com") {
      return path === "/login/oauth/access_token" &&
        body.client_secret === mockApp.clientSecret &&
        Object.hasOwn(users, body.code)
        ? reply({ access_token: `ghu_${body.code}` })
        : reply({ error: "bad_verification_code" });
    }

    const user = users[token.replace(/^ghu_/, "")];
    if (path === "/user") return user ? reply({ id: user.id }) : reply({}, 401);
    if (path === "/user/installations")
      return reply({
        installations: installations.filter(({ id }) =>
          user?.installs.includes(id),
        ),
      });
    if ((match = path.match(/^\/user\/memberships\/orgs\/([^/]+)$/)))
      return user?.installs.length
        ? reply({
            state: "active",
            role: user.orgAdmin.includes(match[1]) ? "admin" : "member",
          })
        : missing();

    if ((match = path.match(/^\/repos\/([^/]+\/[^/]+)\/installation$/))) {
      if (!isAppJwt(token)) return reply({}, 401);
      const installation = owner(match[1]);
      return installation ? reply({ id: installation.id }) : missing();
    }
    if (
      (match = path.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/))
    ) {
      if (!isAppJwt(token)) return reply({}, 401);
      const installation = installations.find(
        ({ id }) => String(id) === match![1],
      );
      if (!installation) return missing();
      if (!match[2]) return reply(installation);
      const repos = (body.repositories as string[]).map(
        (name) => `${installation.account.login}/${name}`,
      );
      if (!repos.every((repo) => Object.hasOwn(installation.repos, repo)))
        return reply({}, 422);
      const next = `ghs_${issued.size + 1}`;
      issued.set(next, {
        installation,
        repos,
        permissions: body.permissions,
      });
      return reply(
        {
          token: next,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
        201,
      );
    }

    match = path.match(/^\/repos\/([^/]+\/[^/]+)(?:\/(.*))?$/);
    if (!match) return missing();
    const [, repo, rest = ""] = match;
    const grant = issued.get(token);
    // Private repositories look missing without a token that covers them.
    if (
      !grant?.repos.includes(repo) ||
      !Object.hasOwn(grant.installation.repos, repo)
    )
      return missing();
    const comment = rest.match(/^issues\/(\d+)\/comments$/);
    if (comment) {
      if (grant.permissions.issues !== "write") return reply({}, 403);
      comments.push({ repo, number: comment[1], body: body.body });
      return reply({ id: comments.length }, 201);
    }
    if (!rest) return reply({ full_name: repo });
    if (grant.permissions.contents !== "read") return reply({}, 403);

    const files = grant.installation.repos[repo];
    const file = (name: string, content = true) => ({
      type: "file",
      name: name.split("/").at(-1),
      path: name,
      size: files[name].length,
      html_url: `https://github.com/${repo}/blob/main/${name}`,
      ...(content && {
        encoding: "base64",
        content: Buffer.from(files[name]).toString("base64"),
      }),
    });
    if (rest === "readme")
      return files["README.md"] ? reply(file("README.md")) : missing();
    const name = decodeURIComponent(rest.replace(/^contents\//, ""));
    if (Object.hasOwn(files, name)) return reply(file(name));
    const children = Object.keys(files).filter((key) =>
      key.startsWith(`${name}/`),
    );
    return children.length
      ? reply(children.map((key) => file(key, false)))
      : missing();
  };

  return { fetch: fetch as typeof globalThis.fetch, comments, issued };
}
