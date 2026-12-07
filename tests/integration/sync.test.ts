import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { comments, conversations, incomingEvents, instagramConnections } from "@/db/schema"
import { InstagramError } from "@/lib/instagram/errors"
import { syncConnection, type SyncDeps } from "@/lib/instagram/sync"
import { dmWindow } from "@/lib/instagram/eligibility"
import type { IgComment, IgMedia, IgMessage } from "@/lib/instagram/types"
import { FakeGateway, T0, createWorld, type World } from "../helpers/world"

const post: IgMedia = {
  id: "media_1",
  caption: "My free productivity template is live!",
  mediaType: "VIDEO",
  mediaProductType: "REELS",
  mediaUrl: null,
  thumbnailUrl: null,
  permalink: null,
  timestamp: new Date("2026-03-01T00:00:00Z"),
  commentsCount: 1,
  likeCount: 0,
}

function comment(id: string, text: string, minutesAgo: number, username = "alex"): IgComment {
  return {
    id,
    text,
    username,
    fromId: `igsid_${username}`,
    timestamp: new Date(T0.getTime() - minutesAgo * 60_000),
    parentId: null,
    hidden: false,
    likeCount: 0,
    replies: [],
  }
}

class ReadGateway extends FakeGateway {
  feed: IgComment[] = []
  mediaError: unknown = null
  listMedia = async () => {
    if (this.mediaError) throw this.mediaError
    return { items: [{ ...post, commentsCount: this.feed.length }], nextCursor: null }
  }
  getMediaComments = async () => ({ items: this.feed, nextCursor: null })
  dms: IgMessage[] = []
  listConversations = async () => ({
    items:
      this.dms.length === 0
        ? []
        : [
            {
              id: "thread_1",
              updatedTime: this.dms[0].createdTime,
              participants: [
                { id: "17840000000000001", username: "studio" },
                { id: "igsid_alex", username: "alex" },
              ],
            },
          ],
    nextCursor: null,
  })
  getConversationMessages = async () => ({ items: this.dms, nextCursor: null })
}

function dm(id: string, sentAt: Date): IgMessage {
  return {
    id,
    createdTime: sentAt,
    text: "Do you ship to Canada?",
    fromId: "igsid_alex",
    fromUsername: "alex",
    toIds: ["17840000000000001"],
    hasAttachments: false,
  }
}

let world: World
let gateway: ReadGateway
let queued: string[]
let deps: SyncDeps

beforeEach(async () => {
  world = await createWorld()
  gateway = new ReadGateway()
  queued = []
  deps = {
    db: world.db,
    now: () => new Date(world.clock.now),
    resolveGateway: () => gateway,
    enqueueEvent: async (eventId) => void queued.push(eventId),
  }
})
afterEach(async () => world.close())

const events = () => world.db.select().from(incomingEvents)

describe("syncConnection", () => {
  it("imports existing comments on the first sync without acting on them", async () => {
    await world.db
      .update(instagramConnections)
      .set({ initialSyncCompletedAt: null })
      .where(eq(instagramConnections.id, world.connectionId))
    gateway.feed = [comment("c_old_1", "LINK please", 600), comment("c_old_2", "Love this", 900)]

    const result = await syncConnection(deps, world.connectionId)

    expect(result).toEqual({ status: "ok", newEvents: 0 })
    expect(await world.db.select().from(comments)).toHaveLength(2)
    expect(await events()).toHaveLength(0)
    expect(queued).toHaveLength(0)
    expect((await world.connection()).initialSyncCompletedAt).not.toBeNull()
  })

  it("queues a new comment once, however many times it is seen again", async () => {
    gateway.feed = [comment("c_new", "Can you send me the link?", 1)]

    expect(await syncConnection(deps, world.connectionId)).toEqual({ status: "ok", newEvents: 1 })
    world.clock.now = new Date(T0.getTime() + 5 * 60_000)
    gateway.feed = [comment("c_newer", "Me too!", 0, "sam"), ...gateway.feed]
    expect(await syncConnection(deps, world.connectionId)).toEqual({ status: "ok", newEvents: 1 })

    expect((await events()).map((event) => event.externalId).sort()).toEqual(["c_new", "c_newer"])
    expect(queued).toHaveLength(2)
  })

  it("never turns the account's own comments into events", async () => {
    gateway.feed = [comment("c_own", "Thanks everyone!", 1, "studio")]

    expect(await syncConnection(deps, world.connectionId)).toEqual({ status: "ok", newEvents: 0 })
    expect(await events()).toHaveLength(0)
  })

  it("puts the connection on hold when Instagram says the authorization expired", async () => {
    gateway.mediaError = new InstagramError({ category: "expired_connection", message: "Error validating access token (#190)" })

    const result = await syncConnection(deps, world.connectionId)

    expect(result.status).toBe("failed")
    expect((await world.connection()).status).toBe("expired")
    expect(await world.activityTitles()).toContain("Automations are on hold because the Instagram connection needs attention")
  })

  it("only opens the reply window for DMs that arrive after message delivery is switched on", async () => {
    gateway.dms = [dm("m_before", new Date(T0.getTime() - 10 * 60_000))]
    await syncConnection(deps, world.connectionId)

    expect(gateway.messageDeliveryEnabled).toBe(1)
    const [before] = await world.db.select().from(conversations)
    expect(dmWindow(before.lastInboundAt, world.clock.now).open).toBe(false)

    world.clock.now = new Date(T0.getTime() + 5 * 60_000)
    gateway.dms = [dm("m_after", new Date(T0.getTime() + 60_000)), ...gateway.dms]
    await syncConnection(deps, world.connectionId)

    expect(gateway.messageDeliveryEnabled).toBe(1)
    const [after] = await world.db.select().from(conversations)
    expect(dmWindow(after.lastInboundAt, world.clock.now).open).toBe(true)
  })
})
