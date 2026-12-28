import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const state = globalThis as typeof globalThis & {
  rigourPgPool?: Pool;
  rigourSystemPgPool?: Pool;
};

function database(
  key: "rigourPgPool" | "rigourSystemPgPool",
  connectionString: string | undefined,
) {
  if (!connectionString) return null;

  if (!state[key]) {
    const pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 2500,
      query_timeout: 2500,
    });
    pool.on("error", () => console.error("Idle PostgreSQL connection error."));
    state[key] = pool;
  }
  return drizzle(state[key], { schema });
}

export function getDb() {
  return database("rigourPgPool", process.env.DATABASE_URL);
}

export function getSystemDb() {
  return database(
    "rigourSystemPgPool",
    process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL,
  );
}

export async function closeDatabasePools() {
  const { rigourPgPool, rigourSystemPgPool } = state;
  delete state.rigourPgPool;
  delete state.rigourSystemPgPool;
  await Promise.all([rigourPgPool?.end(), rigourSystemPgPool?.end()]);
}
