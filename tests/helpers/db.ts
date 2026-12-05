import { openPglite, type Database } from "@/db"

/** Fresh in-memory Postgres with the real migrations applied. */
export async function createTestDb(): Promise<{ db: Database; close: () => Promise<void> }> {
  const handle = await openPglite("memory://")
  return { db: handle.db, close: handle.close }
}
