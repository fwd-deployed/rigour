import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { createGoogleMock } from "../mock-google/server";
import { createSlackMock } from "../mock-slack/server";
import * as schema from "../src/db/schema";
import { seedDatabase } from "../src/db/seed";
import { formerMemberToken, otherWorkspaceMarker } from "./mcp-fixtures";

const verificationLog = "test-results/hosted-verification.log";

/** A second workspace with a same-named account, and a removed member's token. */
async function seedMcpIsolation(db: ReturnType<typeof drizzle<typeof schema>>) {
  const [{ id: defaultWorkspaceId }] = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces);
  const [{ id: workspaceId }] = await db
    .insert(schema.workspaces)
    .values({ name: "Other workspace", slug: "other" })
    .returning();
  const [{ id: userId }] = await db
    .insert(schema.users)
    .values({
      name: "Former member",
      email: "former@example.test",
      passwordHash: "!",
    })
    .returning();
  const [{ id: accountId }] = await db
    .insert(schema.accounts)
    .values({
      workspaceId,
      name: "Northstar Health",
      tier: "Startup",
      fdeOwnerId: userId,
    })
    .returning();
  await db.insert(schema.contextChunks).values({
    workspaceId,
    accountId,
    source: "slack",
    sourceId: "other-workspace",
    content: `PrivateLink notes ${otherWorkspaceMarker}`,
  });
  await db.insert(schema.apiTokens).values({
    workspaceId: defaultWorkspaceId,
    userId,
    name: "Former member",
    tokenHash: createHash("sha256").update(formerMemberToken).digest("hex"),
  });
}

async function main() {
  const hosted = process.argv.includes("--hosted");
  const port = hosted ? 3024 : 3022;
  const origin = `http://127.0.0.1:${port}`;
  const connectionString = process.env.E2E_DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "Set E2E_DATABASE_URL to a local PostgreSQL connection with permission to create databases.",
    );
  }

  const url = new URL(connectionString);
  const name = `rigour_e2e_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
  let created = false;
  let server: ChildProcess | undefined;
  let worker: ChildProcess | undefined;
  const signingSecret = randomBytes(32).toString("hex");
  const slack = createSlackMock({
    appUrl: origin,
    signingSecret,
  });
  const google = createGoogleMock({
    clientId: "mock-google-client",
    clientSecret: "mock-google-secret",
  });
  let stopping = false;

  function stop() {
    stopping = true;
    server?.kill("SIGTERM");
    worker?.kill("SIGTERM");
  }

  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    url.pathname = `/${name}`;
    const pool = new Pool({ connectionString: url.href });
    try {
      const db = drizzle(pool, { schema });
      await migrate(db, { migrationsFolder: "drizzle" });
      if (!hosted) {
        await seedDatabase(db);
        await seedMcpIsolation(db);
      }
    } finally {
      await pool.end();
    }

    if (stopping) return;
    if (hosted) {
      mkdirSync("test-results", { recursive: true });
      rmSync(verificationLog, { force: true });
    }
    const [mock, mockPort] = hosted
      ? ([google, 3025] as const)
      : ([slack, 3023] as const);
    await new Promise<void>((resolve, reject) => {
      mock.once("error", reject);
      mock.listen(mockPort, "127.0.0.1", resolve);
    });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: url.href,
      DATABASE_MIGRATION_URL: url.href,
      SESSION_SECRET: randomBytes(32).toString("hex"),
      RIGOUR_DEPLOYMENT_MODE: hosted ? "hosted" : "self_hosted",
      RIGOUR_EXTENSIONS_MODULE: hosted ? "./e2e/extensions-fixture.mjs" : "",
      EMAIL_PROVIDER: "console",
      APP_URL: origin,
      LINEAR_WEBHOOK_SECRET: "e2e-linear-secret",
      GITHUB_WEBHOOK_SECRET: "e2e-github-secret",
      TRACKER_SYNC_MODE: "mock",
      CONTEXT_INDEX_MODE: "mock",
      CALENDAR_SYNC_MODE: "mock",
      SLACK_BASE_URL: "http://127.0.0.1:3023",
      SLACK_SIGNING_SECRET: signingSecret,
      SLACK_CLIENT_ID: "mock-client",
      SLACK_CLIENT_SECRET: "mock-secret",
      SLACK_ASK_EMOJI: "",
      SLACK_FOLLOWUP_EMOJI: "",
      GOOGLE_SIGNIN_BASE_URL: hosted ? "http://127.0.0.1:3025" : "",
      GOOGLE_SIGNIN_CLIENT_ID: hosted ? "mock-google-client" : "",
      GOOGLE_SIGNIN_CLIENT_SECRET: hosted ? "mock-google-secret" : "",
      INTEGRATION_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      EMBEDDINGS_API_KEY: "",
      EMBEDDINGS_PROVIDER: "mock",
      LLM_PROVIDER: "mock",
    };
    worker = spawn(process.execPath, ["--import", "tsx", "src/worker-cli.ts"], {
      env,
      stdio: "inherit",
    });
    const workerExit = new Promise<void>((resolve) => {
      worker!.once("close", () => resolve());
    });
    try {
      const exitCode = await new Promise<number | null>((resolve, reject) => {
        server = spawn(
          process.execPath,
          [
            "node_modules/next/dist/bin/next",
            "start",
            "--hostname",
            "127.0.0.1",
            "--port",
            String(port),
          ],
          {
            stdio: hosted ? ["inherit", "pipe", "inherit"] : "inherit",
            env,
          },
        );
        if (hosted)
          server.stdout?.on("data", (chunk: Buffer) => {
            appendFileSync(verificationLog, chunk);
          });
        server.once("error", reject);
        server.once("close", resolve);
      });
      if (!stopping) process.exitCode = exitCode || 1;
    } finally {
      worker.kill("SIGTERM");
      await workerExit;
    }
  } finally {
    slack.close();
    slack.closeAllConnections();
    google.close();
    google.closeAllConnections();
    try {
      if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    } finally {
      await admin.end();
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
    }
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Could not start the E2E server.",
  );
  process.exitCode = 1;
});
