import type { Executor } from "@/db"
import { activity } from "@/db/schema"

export type NewActivity = Omit<typeof activity.$inferInsert, "id" | "createdAt"> & { createdAt?: Date }

export async function recordActivity(db: Executor, entry: NewActivity): Promise<void> {
  await db.insert(activity).values(entry)
}

export function handle(username: string | null | undefined): string {
  return username ? `@${username}` : "someone"
}
