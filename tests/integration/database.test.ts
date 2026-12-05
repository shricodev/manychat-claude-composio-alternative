import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { users, workspaces } from "@/db/schema"
import type { Database } from "@/db"
import { createTestDb } from "../helpers/db"

describe("database migrations", () => {
  let db: Database
  let close: () => Promise<void>

  beforeAll(async () => {
    ;({ db, close } = await createTestDb())
  })
  afterAll(async () => close())

  it("applies the schema and enforces one workspace per owner", async () => {
    const ownerId = randomUUID()
    await db.insert(users).values({ id: ownerId, email: "owner@example.com" })
    await db.insert(workspaces).values({ ownerId, name: "First" })
    await expect(db.insert(workspaces).values({ ownerId, name: "Second" })).rejects.toThrow()
    const rows = await db.select().from(workspaces)
    expect(rows).toHaveLength(1)
    expect(rows[0].automationPaused).toBe(false)
  })
})
