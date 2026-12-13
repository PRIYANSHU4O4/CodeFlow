import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __arenaNextJsPostgresqlDb?: NodePgDatabase;
};

let prodPool: Pool | undefined;
let prodDb: NodePgDatabase | undefined;

/**
 * Returns the shared PostgreSQL pool when DATABASE_URL is configured, or null
 * when running without a database (avoiding import-time connection errors).
 */
export function getPool(): Pool | null {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return null;
  }

  const existing =
    process.env.NODE_ENV !== "production"
      ? globalForDb.__arenaNextJsPostgresqlPool
      : prodPool;
  if (existing) {
    return existing;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  if (process.env.NODE_ENV !== "production") {
    globalForDb.__arenaNextJsPostgresqlPool = pool;
  } else {
    prodPool = pool;
  }
  return pool;
}

/**
 * Returns the Drizzle database client when DATABASE_URL is configured, or null
 * otherwise.
 */
export function getDb(): NodePgDatabase | null {
  const pool = getPool();
  if (!pool) {
    return null;
  }

  const existing =
    process.env.NODE_ENV !== "production"
      ? globalForDb.__arenaNextJsPostgresqlDb
      : prodDb;
  if (existing) {
    return existing;
  }

  const db = drizzle(pool);
  if (process.env.NODE_ENV !== "production") {
    globalForDb.__arenaNextJsPostgresqlDb = db;
  } else {
    prodDb = db;
  }
  return db;
}
