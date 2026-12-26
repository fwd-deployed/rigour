import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { seedDatabase } from "../src/db/seed";

async function main() {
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
  let stopping = false;

  function stop() {
    stopping = true;
    server?.kill("SIGTERM");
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
      await seedDatabase(db);
    } finally {
      await pool.end();
    }

    if (stopping) return;
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      server = spawn(
        process.execPath,
        [
          "node_modules/next/dist/bin/next",
          "start",
          "--hostname",
          "127.0.0.1",
          "--port",
          "3022",
        ],
        {
          stdio: "inherit",
          env: {
            ...process.env,
            DATABASE_URL: url.href,
            SESSION_SECRET: randomBytes(32).toString("hex"),
            APP_URL: "http://127.0.0.1:3022",
          },
        },
      );
      server.once("error", reject);
      server.once("close", resolve);
    });
    if (!stopping) process.exitCode = exitCode || 1;
  } finally {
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
