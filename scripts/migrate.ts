/** Applies pending migrations to the Postgres database in DATABASE_URL. */
import path from "node:path"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { requireEnv } from "@/lib/config/env"

async function main() {
  const client = postgres(requireEnv.databaseUrl(), { max: 1, prepare: false })
  try {
    await migrate(drizzle(client), {
      migrationsFolder: path.join(process.cwd(), "db", "migrations"),
    })
    console.log("Migrations applied.")
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
