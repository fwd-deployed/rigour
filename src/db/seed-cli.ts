import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { assertSeedAllowed } from "../lib/env-check";
import * as schema from "./schema";
import { seedDatabase } from "./seed";

async function main() {
  try {
    for (const path of [".env.local", ".env"]) {
      if (existsSync(path)) loadEnvFile(path);
    }
    assertSeedAllowed();
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : "db:seed refused.");
    process.exitCode = 1;
    return;
  }

  const connectionString =
    process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("Set DATABASE_MIGRATION_URL or DATABASE_URL before seeding.");
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await seedDatabase(drizzle(pool, { schema }));
    console.log("Rigour demo data is ready.");
  } finally {
    await pool.end();
  }
}

void main().catch(() => {
  console.error(
    "Could not seed demo data. Check the database connection, migrations, and fixture conflicts.",
  );
  process.exitCode = 1;
});
