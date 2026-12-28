import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { patchAsk } from "@/lib/ask-handlers";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession } from "@/lib/auth-store";
import * as embeddings from "@/lib/ai/embeddings";
import {
  addContextSource,
  indexAccount,
  indexAllAccounts,
} from "@/lib/context-index/store";
import {
  deleteGitHubInstallation,
  finishGitHubInstall,
  startGitHubInstall,
} from "@/lib/github-app-handlers";
import { postTrackerWebhook } from "@/lib/tracker-handlers";
import { pushAskStatus } from "@/lib/trackers";
import { createMockGitHubApp, mockApp } from "../../mock-github/app";
import { githubMerged, githubRequest } from "../../mock-trackers/fixtures";
import * as databaseModule from "./index";
import * as schema from "./schema";
import { runDetached, withWorkspaceDb } from "./workspaces";

const connectionString = process.env.DATABASE_URL;
const secret = "app-webhook-secret";

describe.skipIf(!connectionString)("GitHub App", () => {
  const database = `rigour_test_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  const files = {
    "README.md": "# Private service\n\nOperators sign in through Okta.\n",
    "docs/design.md": "# Design\n\nEvents cross PrivateLink.\n",
  };
  const acmeInstall = {
    id: 101,
    account: { id: 1, login: "acme", type: "Organization" as const },
    repos: { "acme/private_app": files } as Record<string, typeof files>,
  };
  const otherInstall = {
    id: 202,
    account: { id: 2, login: "globex", type: "Organization" as const },
    repos: { "globex/secret": files },
  };
  const github = createMockGitHubApp([acmeInstall, otherInstall], {
    "acme-owner": { id: 10, orgAdmin: ["acme"], installs: [101] },
    "globex-owner": { id: 20, orgAdmin: ["globex"], installs: [202] },
    "acme-reader": { id: 30, orgAdmin: [], installs: [101] },
  });

  type Member = {
    workspaceId: string;
    userId: string;
    cookie: string;
    accountId: string;
  };
  let acme: Member;
  let other: Member;

  async function member(slug: string): Promise<Member> {
    const [{ id: workspaceId }] = await db
      .insert(schema.workspaces)
      .values({ name: slug, slug })
      .returning();
    const [user] = await db
      .insert(schema.users)
      .values({
        email: `${slug}@example.test`,
        name: slug,
        passwordHash: "test-fixture",
        emailVerifiedAt: new Date(),
      })
      .returning();
    await db
      .insert(schema.workspaceMembers)
      .values({ workspaceId, userId: user.id, role: "admin" });
    const [account] = await db
      .insert(schema.accounts)
      .values({
        workspaceId,
        name: slug,
        tier: "Startup",
        fdeOwnerId: user.id,
      })
      .returning();
    return {
      workspaceId,
      userId: user.id,
      accountId: account.id,
      cookie: `${SESSION_COOKIE}=${await createSession(user.id)}`,
    };
  }

  const request = (path: string, cookie: string, init?: object) =>
    new NextRequest(`http://localhost:3000${path}`, {
      headers: { cookie },
      ...init,
    });

  async function install(user: Member, code: string, installationId: number) {
    const started = await startGitHubInstall(
      request("/api/github/app/install", user.cookie),
    );
    const location = new URL(started.headers.get("location")!);
    expect(location.pathname).toBe("/apps/rigour-test/installations/new");
    const state = encodeURIComponent(location.searchParams.get("state")!);
    const finished = await finishGitHubInstall(
      request(
        `/api/github/app/callback?code=${code}&installation_id=${installationId}&setup_action=install&state=${state}`,
        `${user.cookie}; rigour_github_state=${location.searchParams.get("state")}`,
      ),
    );
    return new URL(finished.headers.get("location")!).searchParams.get(
      "github",
    );
  }

  const connections = () => db.select().from(schema.integrationConnections);

  async function ask(user: Member, externalUrl: string) {
    const [record] = await db
      .insert(schema.asks)
      .values({
        workspaceId: user.workspaceId,
        accountId: user.accountId,
        externalUrl,
        title: externalUrl,
        kind: "Blocker",
        waitingOn: "Core Product",
        status: "Blocked",
        priority: "P1",
      })
      .returning();
    return record.id;
  }

  const askStatus = async (id: string) =>
    (await db.select().from(schema.asks).where(eq(schema.asks.id, id)))[0]
      .status;

  async function deliver(
    payload: object,
    event = "pull_request",
    deliveryId: string = randomUUID(),
  ): Promise<{ completed: number }> {
    const { path, body, headers } = githubRequest(payload, secret);
    const response = await postTrackerWebhook(
      new NextRequest(`http://localhost${path}`, {
        method: "POST",
        headers: {
          ...headers,
          "X-GitHub-Event": event,
          "X-GitHub-Delivery": deliveryId,
        },
        body,
      }),
      "github",
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  const index = async (user: Member) => {
    return withWorkspaceDb(user.workspaceId, () =>
      indexAccount(user.accountId),
    );
  };

  const source = async (user: Member, url: string) => {
    await withWorkspaceDb(user.workspaceId, () =>
      addContextSource(user.accountId, url),
    );
  };

  const chunks = async () =>
    (await db.select().from(schema.contextChunks)).map((chunk) => ({
      workspaceId: chunk.workspaceId,
      sourceId: chunk.sourceId,
      connected: Boolean(chunk.connectionId),
    }));

  beforeAll(async () => {
    admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(connectionString!);
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.href });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: "drizzle" });
    vi.spyOn(databaseModule, "getDb").mockReturnValue(db);
    vi.spyOn(databaseModule, "getSystemDb").mockReturnValue(db);
    vi.stubGlobal("fetch", github.fetch);
    for (const [name, value] of Object.entries({
      RIGOUR_DEPLOYMENT_MODE: "hosted",
      APP_URL: "http://localhost:3000",
      INTEGRATION_ENCRYPTION_KEY: "ab".repeat(32),
      TRACKER_SYNC_MODE: "live",
      CONTEXT_INDEX_MODE: "live",
      GITHUB_TOKEN: "ghp_shared_token_must_not_be_used",
      GITHUB_WEBHOOK_SECRET: secret,
      GITHUB_APP_ID: mockApp.appId,
      GITHUB_APP_SLUG: mockApp.appSlug,
      // As a single-line environment variable.
      GITHUB_APP_PRIVATE_KEY: mockApp.privateKey.replaceAll("\n", "\\n"),
      GITHUB_APP_CLIENT_ID: mockApp.clientId,
      GITHUB_APP_CLIENT_SECRET: mockApp.clientSecret,
    }))
      vi.stubEnv(name, value);
    acme = await member("acme");
    other = await member("globex");
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin?.end();
  });

  it("links only installations that the signed-in GitHub user owns", async () => {
    // A forged installation ID, a user who is not an org owner, a bad code.
    expect(await install(acme, "acme-owner", 202)).toBe("failed");
    expect(await install(acme, "acme-reader", 101)).toBe("failed");
    expect(await install(acme, "nobody", 101)).toBe("failed");
    expect(await connections()).toEqual([]);

    expect(await install(acme, "acme-owner", 101)).toBe("connected");
    expect(await install(other, "globex-owner", 202)).toBe("connected");
    // One installation belongs to one workspace.
    expect(await install(other, "acme-owner", 101)).toBe("failed");
    expect(
      (await connections()).map((row) => [
        row.externalAccountId,
        row.workspaceId,
      ]),
    ).toEqual([
      ["101", acme.workspaceId],
      ["202", other.workspaceId],
    ]);
  });

  it("rejects a callback without the state that this browser started", async () => {
    const response = await finishGitHubInstall(
      request(
        "/api/github/app/callback?code=acme-owner&installation_id=101&state=x",
        acme.cookie,
      ),
    );
    expect(response.headers.get("location")).toContain("github=failed");
  });

  it("pushes issue status only to the workspace's installed repositories", async () => {
    const info = vi.spyOn(console, "warn").mockImplementation(() => {});
    const id = await ask(acme, "https://github.com/acme/private_app/issues/7");
    const response = await withWorkspaceDb(acme.workspaceId, () =>
      patchAsk(
        request(`/api/asks/${id}`, acme.cookie, {
          method: "PATCH",
          headers: { cookie: acme.cookie, "content-type": "application/json" },
          body: JSON.stringify({ status: "In Progress" }),
        }),
        { params: Promise.resolve({ id }) },
        (task) => void task(),
      ),
    );
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(github.comments).toHaveLength(1));
    expect(github.comments[0]).toEqual({
      repo: "acme/private_app",
      number: "7",
      body: "The linked Rigour ask is now **In Progress**.",
    });
    expect([...github.issued.values()].at(-1)).toMatchObject({
      repos: ["acme/private_app"],
      permissions: { issues: "write", pull_requests: "write" },
    });

    for (const url of [
      "https://github.com/globex/secret/issues/1",
      "https://github.com/acme/not-installed/issues/1",
    ])
      await pushAskStatus(url, "Done", acme.workspaceId);
    expect(github.comments).toHaveLength(1);
    expect(info).toHaveBeenCalledTimes(2);
    info.mockRestore();
  });

  it("completes asks only in the workspace that owns the installation", async () => {
    const pull = "https://github.com/acme/private_app/pull/9";
    const mine = await ask(acme, pull);
    const theirs = await ask(other, pull);
    const merged = (installation?: number) => ({
      ...githubMerged(pull),
      ...(installation && { installation: { id: installation } }),
    });
    // Unknown installations and, in hosted mode, repository webhooks.
    expect(await deliver(merged(999))).toEqual({ completed: 0 });
    expect(await deliver(merged())).toEqual({ completed: 0 });
    expect(await deliver(merged(101))).toEqual({ completed: 1 });
    expect(await askStatus(mine)).toBe("Done");
    expect(await askStatus(theirs)).toBe("Blocked");
  });

  it("indexes private repositories through the installation", async () => {
    await source(acme, "https://github.com/acme/private_app");
    await source(other, "https://github.com/acme/private_app");

    expect(await index(acme)).toEqual({ documents: 2, errors: [] });
    expect([...github.issued.values()].at(-1)).toMatchObject({
      repos: ["acme/private_app"],
      permissions: { contents: "read" },
    });
    // Another workspace cannot read it, though the app has it installed.
    expect(await index(other)).toEqual({
      documents: 0,
      errors: [
        {
          source: "acme/private_app",
          message: "The GitHub App is not installed on acme/private_app.",
        },
      ],
    });
    expect(await chunks()).toEqual(
      ["README.md", "docs/design.md"].map((path) => ({
        workspaceId: acme.workspaceId,
        sourceId: `acme/private_app:${path}`,
        connected: true,
      })),
    );
  });

  it("drops indexed content when access to a repository is revoked", async () => {
    const removed = {
      action: "removed",
      installation: { id: 101 },
      repositories_removed: [{ full_name: "acme/private_app" }],
    };
    await deliver(removed, "installation_repositories");
    expect(await chunks()).toEqual([]);

    // Also without the webhook, at the next index.
    expect((await index(acme)).documents).toBe(2);
    delete acmeInstall.repos["acme/private_app"];
    expect((await index(acme)).errors).toHaveLength(1);
    expect(await chunks()).toEqual([]);
    acmeInstall.repos["acme/private_app"] = files;
  });

  it("does not restore content revoked while it was loading", async () => {
    let revoked = false;
    vi.stubGlobal("fetch", (async (input, init) => {
      const response = await github.fetch(input, init);
      // The last file that indexing downloads.
      if (!revoked && String(input).endsWith("/contents/docs/design.md")) {
        revoked = true;
        delete acmeInstall.repos["acme/private_app"];
        await runDetached(() =>
          deliver(
            {
              action: "removed",
              installation: { id: 101 },
              repositories_removed: [{ full_name: "acme/private_app" }],
            },
            "installation_repositories",
          ),
        );
      }
      return response;
    }) satisfies typeof fetch);
    try {
      expect(await index(acme)).toEqual({
        documents: 0,
        errors: [
          {
            source: "acme/private_app",
            message: "The GitHub App is not installed on acme/private_app.",
          },
        ],
      });
      expect(revoked).toBe(true);
      expect(await chunks()).toEqual([]);
    } finally {
      vi.stubGlobal("fetch", github.fetch);
      acmeInstall.repos["acme/private_app"] = files;
    }
  });

  it("ignores a redelivered removal once the repository is restored", async () => {
    const removed = {
      action: "removed",
      installation: { id: 101 },
      repositories_removed: [{ full_name: "acme/private_app" }],
    };
    const deliveryId = randomUUID();
    await deliver(removed, "installation_repositories", deliveryId);
    expect((await index(acme)).documents).toBe(2);
    await deliver(removed, "installation_repositories", deliveryId);
    expect(await chunks()).toHaveLength(2);
  });

  it("checks access for a source that failed partway through", async () => {
    await db.delete(schema.contextChunks);
    const embed = vi
      .spyOn(embeddings, "embedTexts")
      .mockResolvedValueOnce({ model: "test", vectors: [] })
      .mockImplementationOnce(async () => {
        delete acmeInstall.repos["acme/private_app"];
        throw new Error("Embedding failed.");
      });
    try {
      expect((await index(acme)).documents).toBe(0);
      expect(embed).toHaveBeenCalledTimes(2);
      expect(await chunks()).toEqual([]);
    } finally {
      embed.mockRestore();
      acmeInstall.repos["acme/private_app"] = files;
    }
  });

  it("does not deadlock a bulk run with indexing one of its accounts", async () => {
    const [later] = await db
      .insert(schema.accounts)
      .values({
        workspaceId: acme.workspaceId,
        name: "later",
        tier: "Startup",
        fdeOwnerId: acme.userId,
      })
      .returning();
    const second = { ...acme, accountId: later.id };
    await source(second, "https://github.com/acme/private_app");

    let downloads = 0;
    let single: ReturnType<typeof index> | undefined;
    vi.stubGlobal("fetch", (async (input, init) => {
      // The second account that the bulk run loads.
      if (String(input).endsWith("/readme") && ++downloads === 2) {
        single = runDetached(() => index(second));
        await Promise.race([
          single,
          new Promise((resolve) => setTimeout(resolve, 500)),
        ]);
      }
      return github.fetch(input, init);
    }) satisfies typeof fetch);
    try {
      expect(await indexAllAccounts(acme.workspaceId)).toEqual({
        documents: 4,
        errors: [],
      });
      expect(await single).toEqual({ documents: 2, errors: [] });
    } finally {
      vi.stubGlobal("fetch", github.fetch);
      await db.delete(schema.accounts).where(eq(schema.accounts.id, later.id));
    }
  });

  it("unlinks on disconnect and on uninstall", async () => {
    expect((await index(acme)).documents).toBe(2);
    const [mine, theirs] = await connections();
    const remove = (user: Member) =>
      deleteGitHubInstallation(
        request("/api/github/app/installations/x", user.cookie, {
          method: "DELETE",
          headers: { cookie: user.cookie },
        }),
        { params: Promise.resolve({ id: mine.id }) },
      );
    expect((await remove(other)).status).toBe(404);
    expect((await remove(acme)).status).toBe(204);
    expect(await chunks()).toEqual([]);

    await deliver(
      { action: "deleted", installation: { id: 202 } },
      "installation",
    );
    expect(theirs.externalAccountId).toBe("202");
    expect(await connections()).toEqual([]);
  });
});
