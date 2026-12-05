import path from "node:path"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"
import { ConfigError, env } from "@/lib/config/env"
import * as schema from "./schema"

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0]
/** Either the database or an open transaction; query helpers accept both. */
export type Executor = Database | Transaction

export { schema }

const MIGRATIONS_FOLDER = path.join(process.cwd(), "db", "migrations")

interface DatabaseHandle {
  db: Database
  driver: "postgres" | "pglite"
  close: () => Promise<void>
}

// Next.js re-evaluates modules on hot reload; keep one connection per process.
const globalStore = globalThis as typeof globalThis & { __appDatabase?: Promise<DatabaseHandle> }

export function getDatabaseHandle(): Promise<DatabaseHandle> {
  if (!globalStore.__appDatabase) {
    globalStore.__appDatabase = openDatabase().catch((error) => {
      globalStore.__appDatabase = undefined
      throw error
    })
  }
  return globalStore.__appDatabase
}

export async function getDb(): Promise<Database> {
  return (await getDatabaseHandle()).db
}

async function openDatabase(): Promise<DatabaseHandle> {
  const config = env()
  if (config.DATABASE_URL) return openPostgres(config.DATABASE_URL)
  if (config.DEMO_MODE) {
    return openPglite(process.env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"))
  }
  throw new ConfigError(
    "DATABASE_URL is not set. Add a Postgres connection string, or set DEMO_MODE=true to run on an embedded database."
  )
}

async function openPostgres(url: string): Promise<DatabaseHandle> {
  const { default: postgres } = await import("postgres")
  const { drizzle } = await import("drizzle-orm/postgres-js")
  // Supabase's transaction pooler does not support prepared statements.
  const client = postgres(url, { prepare: false, max: 10 })
  return {
    db: drizzle(client, { schema }) as unknown as Database,
    driver: "postgres",
    close: () => client.end(),
  }
}

/**
 * Embedded Postgres for demo mode and tests. Pass "memory://" for a throwaway database.
 * Migrations are applied on open because there is no separate migrate step for it.
 */
export async function openPglite(dataDir: string): Promise<DatabaseHandle> {
  const { PGlite } = await import("@electric-sql/pglite")
  const { drizzle } = await import("drizzle-orm/pglite")
  const { migrate } = await import("drizzle-orm/pglite/migrator")
  if (!dataDir.startsWith("memory://")) {
    const { mkdir } = await import("node:fs/promises")
    await mkdir(path.dirname(dataDir), { recursive: true })
  }
  const client = new PGlite(dataDir)
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  return { db: db as unknown as Database, driver: "pglite", close: () => client.close() }
}
