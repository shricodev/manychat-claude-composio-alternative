import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Database } from "@/db"
import {
  activity,
  comments,
  conversations,
  drafts,
  executionActions,
  instagramConnections,
  users,
  workspaces,
} from "@/db/schema"
import { seedDemoWorkspace } from "@/lib/demo/seed"
import { simulateInteraction } from "@/lib/demo/simulate"
import { gatewayForConnection } from "@/lib/instagram/gateway"
import { createTestDb } from "../helpers/db"

let db: Database
let close: () => Promise<void>
let workspaceId: string

beforeAll(async () => {
  ;({ db, close } = await createTestDb())
  const userId = "33333333-3333-4333-8333-333333333333"
  await db.insert(users).values({ id: userId, isDemo: true })
  const [workspace] = await db.insert(workspaces).values({ ownerId: userId, mode: "demo" }).returning()
  workspaceId = workspace.id
  await seedDemoWorkspace(db, workspaceId)
}, 60_000)
afterAll(async () => close())

const byUser = async (username: string) =>
  (await db.select().from(comments).where(eq(comments.workspaceId, workspaceId))).filter(
    (comment) => comment.authorUsername === username
  )

describe("demo seed", () => {
  it("delivers the template to people who asked for it, in every phrasing", async () => {
    for (const username of ["jordan.designs", "samira.k", "priya.codes"]) {
      const [comment] = await byUser(username)
      expect(comment.privateReplyStatus, username).toBe("sent")
    }
  })

  it("does not message people who only complimented the reel", async () => {
    const [comment] = await byUser("the.daily.planner")
    expect(comment.privateReplyStatus).toBe("none")
  })

  it("escalates the complaint and the refund request instead of answering", async () => {
    const [complaint] = await byUser("marcus.r")
    expect(complaint).toMatchObject({ needsAttention: true, attentionReason: "escalated", privateReplyStatus: "none" })
    const threads = await db.select().from(conversations).where(eq(conversations.workspaceId, workspaceId))
    const refund = threads.find((thread) => thread.externalId === "demo_conversation_lena.creates")
    expect(refund).toMatchObject({ status: "needs_review", statusReason: "escalated" })
  })

  it("answers the follow-up DM with the approved bundle link", async () => {
    const actions = await db.select().from(executionActions).where(eq(executionActions.workspaceId, workspaceId))
    const dmReplies = actions.filter((action) => action.type === "dm_reply" && action.status === "completed")
    expect(dmReplies.some((action) => action.text.includes("https://notionwithmaya.example.com/bundle"))).toBe(true)
    expect(dmReplies.length).toBeGreaterThanOrEqual(3)
  })

  it("leaves drafts waiting for approval and a conversation under human control", async () => {
    const pending = (await db.select().from(drafts).where(eq(drafts.workspaceId, workspaceId))).filter(
      (draft) => draft.status === "pending"
    )
    expect(pending.length).toBe(2)
    const threads = await db.select().from(conversations).where(eq(conversations.workspaceId, workspaceId))
    expect(threads.find((thread) => thread.externalId === "demo_conversation_nina.studio")?.status).toBe("human_takeover")
  })

  it("marks every recorded action as simulated", async () => {
    const rows = await db.select().from(activity).where(eq(activity.workspaceId, workspaceId))
    const sends = rows.filter((row) => row.actionId)
    expect(sends.length).toBeGreaterThan(5)
    expect(sends.every((row) => row.detail.simulated === true)).toBe(true)
  })

  it("only ever uses the simulated gateway, and refuses to simulate on a live connection", async () => {
    const [connection] = await db.select().from(instagramConnections).where(eq(instagramConnections.workspaceId, workspaceId))
    expect(gatewayForConnection(db, connection).kind).toBe("demo")
    await expect(
      simulateInteraction(db, { ...connection, provider: "composio" }, { kind: "dm", username: "x", text: "hi", at: new Date() })
    ).rejects.toThrow(/demo/)
  })
})
