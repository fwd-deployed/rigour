import { createSign } from "node:crypto";
import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import { contextChunks, integrationConnections } from "@/db/schema";
import {
  resolveWorkspaceId,
  runDetached,
  withActiveWorkspaceDb,
  withWorkspaceDb,
  type WorkspaceDb,
} from "@/db/workspaces";
import { getExtensions } from "./extensions/registry";
import type { OAuthAppConfig } from "./extensions/types";
import { saveConnection } from "./integration-store";
import { readJson } from "./integration-adapter";

export type GitHubApp = OAuthAppConfig & { appId: string; privateKey: string };

/** The configured GitHub App, or null to fall back to `GITHUB_TOKEN`. */
export async function githubApp(): Promise<GitHubApp | null> {
  const config = await getExtensions().oauth.getConfig("github");
  return config?.appId && config.privateKey ? (config as GitHubApp) : null;
}

const segment = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

function appJwt({ appId, privateKey }: GitHubApp) {
  const now = Math.floor(Date.now() / 1000);
  // Backdated to allow for clock drift; GitHub caps the lifetime at 10 minutes.
  const unsigned = `${segment({ alg: "RS256", typ: "JWT" })}.${segment({ iat: now - 60, exp: now + 540, iss: appId })}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(privateKey.replaceAll("\\n", "\n"), "base64url");
  return `${unsigned}.${signature}`;
}

export function githubRequest(path: string, token: string, body?: object) {
  return fetch(`https://api.github.com${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "rigour",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

const permissions = {
  read: { contents: "read" },
  write: { issues: "write", pull_requests: "write" },
};

const tokenMarginMs = 5 * 60_000;
const tokens = new Map<string, { token: string; expiresAt: number }>();

/** A token limited to one repository and to what the purpose needs. */
async function installationToken(
  app: GitHubApp,
  installationId: string,
  repo: string,
  purpose: keyof typeof permissions,
) {
  const key = JSON.stringify([app.appId, installationId, repo, purpose]);
  const cached = tokens.get(key);
  if (cached && cached.expiresAt > Date.now() + tokenMarginMs)
    return cached.token;
  const result: { token: string; expires_at: string } = await readJson(
    await githubRequest(
      `/app/installations/${installationId}/access_tokens`,
      appJwt(app),
      {
        repositories: [repo.split("/")[1]],
        permissions: permissions[purpose],
      },
    ),
  );
  tokens.set(key, {
    token: result.token,
    expiresAt: Date.parse(result.expires_at),
  });
  return result.token;
}

const isGitHub = eq(integrationConnections.provider, "github");

export function listInstallations() {
  return withActiveWorkspaceDb((db) =>
    db
      .select({
        id: integrationConnections.id,
        installationId: integrationConnections.externalAccountId,
      })
      .from(integrationConnections)
      .where(isGitHub)
      .orderBy(asc(integrationConnections.createdAt)),
  );
}

/**
 * Access to `owner/repo` through one of the workspace's installations, or null
 * when none of them includes the repository.
 */
export async function repoAccess(
  app: GitHubApp,
  workspaceId: string,
  repo: string,
  purpose: keyof typeof permissions,
) {
  const installations = await withWorkspaceDb(workspaceId, () =>
    listInstallations(),
  );
  if (!installations.length) return null;
  const response = await githubRequest(
    `/repos/${repo}/installation`,
    appJwt(app),
  );
  if (response.status === 404) return null;
  const { id }: { id: number } = await readJson(response);
  const installation = installations.find(
    (item) => item.installationId === String(id),
  );
  return installation
    ? {
        connectionId: installation.id,
        token: await installationToken(app, String(id), repo, purpose),
      }
    : null;
}

export async function installationAccount(
  app: GitHubApp,
  installationId: string,
) {
  try {
    const { account }: { account: { login: string } } = await readJson(
      await githubRequest(`/app/installations/${installationId}`, appJwt(app)),
    );
    return account.login;
  } catch {
    return null;
  }
}

export function saveInstallation(workspaceId: string, installationId: string) {
  return withWorkspaceDb(workspaceId, () =>
    saveConnection({
      provider: "github",
      externalAccountId: installationId,
      authType: "oauth",
      // Tokens are minted on demand from the app's private key.
      accessToken: "",
    }),
  );
}

export async function findInstallationWorkspace(installationId: string) {
  const find = async (db: Pick<WorkspaceDb, "select">) => {
    const [connection] = await db
      .select({ workspaceId: integrationConnections.workspaceId })
      .from(integrationConnections)
      .where(
        and(
          isGitHub,
          eq(integrationConnections.externalAccountId, installationId),
        ),
      );
    return connection?.workspaceId;
  };
  if ((process.env.RIGOUR_DEPLOYMENT_MODE ?? "self_hosted") === "self_hosted")
    return withActiveWorkspaceDb(find);
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return runDetached(() => find(db));
}

/**
 * Held to the end of the transaction, so revoked content is not deleted while
 * the indexer is still writing it.
 */
export function lockRepositoryAccess(db: Pick<WorkspaceDb, "execute">) {
  return db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`github-access:${resolveWorkspaceId()}`}, 0))`,
  );
}

/** Unlinks an installation and deletes what was indexed through it. */
export function removeInstallation(connectionId: string) {
  return withActiveWorkspaceDb(async (db) => {
    await lockRepositoryAccess(db);
    const [connection] = await db
      .select({ id: integrationConnections.id })
      .from(integrationConnections)
      .where(and(isGitHub, eq(integrationConnections.id, connectionId)));
    if (!connection) return false;
    await db
      .delete(contextChunks)
      .where(eq(contextChunks.connectionId, connectionId));
    await db
      .delete(integrationConnections)
      .where(eq(integrationConnections.id, connectionId));
    return true;
  });
}

/** Deletes what was indexed from repositories removed from an installation. */
export function removeRepositoryChunks(
  installationId: string,
  repos: string[],
) {
  return withActiveWorkspaceDb(async (db) => {
    if (!repos.length) return;
    await lockRepositoryAccess(db);
    await db.delete(contextChunks).where(
      and(
        inArray(
          contextChunks.connectionId,
          db
            .select({ id: integrationConnections.id })
            .from(integrationConnections)
            .where(
              and(
                isGitHub,
                eq(integrationConnections.externalAccountId, installationId),
              ),
            ),
        ),
        or(
          ...repos.map((repo) =>
            like(
              contextChunks.sourceId,
              `${repo.toLowerCase().replaceAll("_", "\\_")}:%`,
            ),
          ),
        ),
      ),
    );
  });
}
