import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const state = globalThis as typeof globalThis & { rigourPgPool?: Pool };

export function getDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;

  if (!state.rigourPgPool) {
    const pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 2500,
      query_timeout: 2500,
    });
    pool.on("error", () => console.error("Idle PostgreSQL connection error."));
    state.rigourPgPool = pool;
  }
  return drizzle(state.rigourPgPool, { schema });
}
