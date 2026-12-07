import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import type { Database } from "@/db"
import { automations, instagramConnections, media, syncCheckpoints } from "@/db/schema"
import type { ConnectionRow, MediaRow } from "@/db/types"
import { recordActivity } from "@/lib/activity/record"
import { log } from "@/lib/log"
import { parseCapabilities, type Capabilities } from "./capabilities"
import { describeInstagramError, toInstagramError } from "./errors"
import { ingestComment, ingestMessages, upsertConversation, type IngestContext } from "./ingest"
import type { InstagramGateway } from "./types"

/** Re-read this much before the last checkpoint so nothing arriving mid-sync is missed. */
const OVERLAP_MS = 10 * 60 * 1000
/** Even an apparently unchanged post is re-checked this often. */
const FULL_RECHECK_MS = 30 * 60 * 1000
const MEDIA_PAGE = 25
const ALWAYS_WATCHED = 5
const WATCHED_WITH_AUTOMATION = 10
const MAX_WATCHED = 15
const COMMENT_PAGES_PER_MEDIA = 2
const CONVERSATIONS_PER_SYNC = 20
const MESSAGES_PER_CONVERSATION = 20

export interface SyncDeps {
  db: Database
  now: () => Date
  resolveGateway: (connection: ConnectionRow) => InstagramGateway
  enqueueEvent: (eventId: string) => Promise<void>
}

export type SyncResult =
  | { status: "ok"; newEvents: number }
  | { status: "skipped"; reason: string }
  | { status: "failed"; error: string }

/**
 * Pulls recent activity for one connected account through Composio and turns anything new into
 * events. The first run only imports history: it sets the boundary after which interactions count
 * as new, and creates no events.
 */
export async function syncConnection(deps: SyncDeps, connectionId: string): Promise<SyncResult> {
  const { db } = deps
  const [connection] = await db.select().from(instagramConnections).where(eq(instagramConnections.id, connectionId))
  if (!connection) return { status: "skipped", reason: "The connection no longer exists." }
  if (connection.provider === "demo") return { status: "skipped", reason: "Demo data does not sync." }
  if (connection.status !== "active") return { status: "skipped", reason: "The connection is not active." }

  const now = deps.now()
  const initial = connection.initialSyncCompletedAt === null
  const ctx: IngestContext = { db, connection, source: "sync", createEvents: !initial, now }
  const capabilities = parseCapabilities(connection.capabilities)
  const eventIds: string[] = []
  const problems: string[] = []

  let gateway: InstagramGateway
  try {
    gateway = deps.resolveGateway(connection)
    const status = await gateway.getConnectionStatus()
    if (status.state !== "active") {
      await markUnavailable(deps, connection, status.state === "revoked" ? "revoked" : "expired", status.reason)
      return { status: "failed", error: describeInstagramError("expired_connection") }
    }
  } catch (error) {
    return fail(deps, connection, error)
  }

  if (!connection.messagingEnabledAt) {
    try {
      await gateway.enableMessageDelivery()
      connection.messagingEnabledAt = now
      await db
        .update(instagramConnections)
        .set({ messagingEnabledAt: now })
        .where(eq(instagramConnections.id, connection.id))
    } catch (error) {
      const failure = toInstagramError(error, false)
      if (failure.category === "expired_connection") return fail(deps, connection, error)
      log.warn("sync.message_delivery_not_enabled", { connectionId: connection.id, category: failure.category, composioLogId: failure.logId })
      problems.push("Replying to direct messages isn't switched on for this account yet. ManyChat <> Composio will try again on the next sync.")
    }
  }

  let mediaRows: MediaRow[] = []
  let changed = new Set<string>()
  try {
    ;({ rows: mediaRows, changed } = await syncMedia(ctx, gateway))
    capabilities.media = "available"
  } catch (error) {
    const failure = toInstagramError(error, false)
    if (failure.category === "expired_connection") return fail(deps, connection, error)
    if (failure.category === "missing_permission") capabilities.media = "missing"
    problems.push(describeInstagramError(failure.category))
  }

  try {
    const watched = await watchedMedia(ctx, mediaRows, initial)
    for (const row of watched) {
      const due = !row.lastCommentSyncAt || now.getTime() - row.lastCommentSyncAt.getTime() > FULL_RECHECK_MS
      if (!changed.has(row.id) && !due) continue
      if (row.commentsCount === 0 && row.lastCommentSyncAt) continue
      eventIds.push(...(await syncComments(ctx, gateway, row)))
    }
    capabilities.readComments = "available"
  } catch (error) {
    const failure = toInstagramError(error, false)
    if (failure.category === "expired_connection") return fail(deps, connection, error)
    if (failure.category === "missing_permission") capabilities.readComments = "missing"
    problems.push(describeInstagramError(failure.category))
  }

  try {
    eventIds.push(...(await syncConversations(ctx, gateway, initial)))
    capabilities.readMessages = "available"
  } catch (error) {
    const failure = toInstagramError(error, false)
    if (failure.category === "expired_connection") return fail(deps, connection, error)
    if (failure.category === "missing_permission") capabilities.readMessages = "missing"
    problems.push(describeInstagramError(failure.category))
  }

  await db
    .update(instagramConnections)
    .set({
      capabilities: mergeCapabilities(connection, capabilities),
      lastSyncedAt: now,
      lastSyncError: problems.length > 0 ? [...new Set(problems)].join(" ") : null,
      initialSyncCompletedAt: connection.initialSyncCompletedAt ?? now,
      syncRequestedAt: null,
    })
    .where(eq(instagramConnections.id, connection.id))
  for (const eventId of eventIds) await deps.enqueueEvent(eventId)
  log.info("sync.completed", {
    workspaceId: connection.workspaceId,
    connectionId: connection.id,
    newEvents: eventIds.length,
    initial,
    problems: problems.length,
  })
  return { status: "ok", newEvents: eventIds.length }
}

/** Write capabilities are owned by the executor; a sync only updates what it can observe by reading. */
function mergeCapabilities(connection: ConnectionRow, read: Capabilities): Capabilities {
  const current = parseCapabilities(connection.capabilities)
  return { ...current, media: read.media, readComments: read.readComments, readMessages: read.readMessages }
}

async function fail(deps: SyncDeps, connection: ConnectionRow, error: unknown): Promise<SyncResult> {
  const failure = toInstagramError(error, false)
  const message = describeInstagramError(failure.category)
  if (failure.category === "expired_connection") {
    await markUnavailable(deps, connection, "expired", message)
  } else {
    await deps.db
      .update(instagramConnections)
      .set({ lastSyncError: message, syncRequestedAt: null })
      .where(eq(instagramConnections.id, connection.id))
  }
  log.warn("sync.failed", { connectionId: connection.id, category: failure.category, composioLogId: failure.logId })
  return { status: "failed", error: message }
}

async function markUnavailable(
  deps: SyncDeps,
  connection: ConnectionRow,
  status: "expired" | "revoked",
  reason: string | null
) {
  await deps.db
    .update(instagramConnections)
    .set({ status, statusReason: reason, lastSyncError: describeInstagramError("expired_connection"), syncRequestedAt: null })
    .where(eq(instagramConnections.id, connection.id))
  await recordActivity(deps.db, {
    workspaceId: connection.workspaceId,
    title: "Automations are on hold because the Instagram connection needs attention",
    status: "needs_attention",
    kind: "system",
    actionType: "connection",
    detail: { failureExplanation: describeInstagramError("expired_connection") },
  })
}

async function syncMedia(ctx: IngestContext, gateway: InstagramGateway) {
  const { db, connection } = ctx
  const page = await gateway.listMedia({ limit: MEDIA_PAGE })
  const before = await db.select().from(media).where(eq(media.connectionId, connection.id))
  const previous = new Map(before.map((row) => [row.externalId, row]))
  const changed = new Set<string>()
  for (const item of page.items) {
    const [row] = await db
      .insert(media)
      .values({
        workspaceId: connection.workspaceId,
        connectionId: connection.id,
        externalId: item.id,
        caption: item.caption,
        mediaType: item.mediaType,
        mediaProductType: item.mediaProductType,
        mediaUrl: item.mediaUrl,
        thumbnailUrl: item.thumbnailUrl,
        permalink: item.permalink,
        publishedAt: item.timestamp,
        commentsCount: item.commentsCount,
        likeCount: item.likeCount,
        syncedAt: ctx.now,
      })
      .onConflictDoUpdate({
        target: [media.connectionId, media.externalId],
        set: {
          caption: item.caption,
          mediaUrl: item.mediaUrl,
          thumbnailUrl: item.thumbnailUrl,
          permalink: item.permalink,
          commentsCount: item.commentsCount,
          likeCount: item.likeCount,
          syncedAt: ctx.now,
        },
      })
      .returning()
    const old = previous.get(item.id)
    if (!old || old.commentsCount !== item.commentsCount || item.commentsCount === null) changed.add(row.id)
  }
  const rows = await db
    .select()
    .from(media)
    .where(eq(media.connectionId, connection.id))
    .orderBy(desc(media.publishedAt))
  return { rows, changed }
}

/**
 * Posts whose comments are read this cycle: the newest few for the inbox, anything an active
 * automation targets, and a wider recent window when an automation covers all posts.
 */
async function watchedMedia(ctx: IngestContext, rows: MediaRow[], initial: boolean): Promise<MediaRow[]> {
  if (initial) return rows.slice(0, ALWAYS_WATCHED)
  const active = await ctx.db
    .select({ definition: automations.definition })
    .from(automations)
    .where(
      and(
        eq(automations.workspaceId, ctx.connection.workspaceId),
        eq(automations.status, "active"),
        eq(automations.triggerType, "comment"),
        isNull(automations.deletedAt)
      )
    )
  const targeted = new Set<string>()
  let coversAll = false
  for (const { definition } of active) {
    if (definition.mediaScope.type === "all") coversAll = true
    else definition.mediaScope.mediaIds.forEach((id) => targeted.add(id))
  }
  const recent = rows.slice(0, coversAll ? WATCHED_WITH_AUTOMATION : ALWAYS_WATCHED)
  const watched = new Map<string, MediaRow>()
  for (const row of rows) if (targeted.has(row.id)) watched.set(row.id, row)
  for (const row of recent) watched.set(row.id, row)
  return [...watched.values()].slice(0, MAX_WATCHED)
}

async function syncComments(ctx: IngestContext, gateway: InstagramGateway, row: MediaRow): Promise<string[]> {
  const { db, connection } = ctx
  const [checkpoint] = await db
    .select()
    .from(syncCheckpoints)
    .where(
      and(
        eq(syncCheckpoints.connectionId, connection.id),
        eq(syncCheckpoints.scope, "comments"),
        eq(syncCheckpoints.scopeKey, row.externalId)
      )
    )
  const stopBefore = checkpoint?.lastSeenAt ? checkpoint.lastSeenAt.getTime() - OVERLAP_MS : 0
  const eventIds: string[] = []
  let newest = checkpoint?.lastSeenAt ?? null
  let cursor: string | null = null

  for (let pageNumber = 0; pageNumber < COMMENT_PAGES_PER_MEDIA; pageNumber += 1) {
    const page = await gateway.getMediaComments(row.externalId, { after: cursor, limit: 50 })
    for (const comment of page.items) {
      eventIds.push(...(await ingestComment(ctx, row, comment)))
      if (!newest || comment.timestamp > newest) newest = comment.timestamp
    }
    // Comments arrive newest first, so a page entirely older than the checkpoint ends the walk.
    const reachedKnown = page.items.length > 0 && page.items.every((comment) => comment.timestamp.getTime() < stopBefore)
    if (!page.nextCursor || reachedKnown) break
    cursor = page.nextCursor
  }

  await db
    .insert(syncCheckpoints)
    .values({ connectionId: connection.id, scope: "comments", scopeKey: row.externalId, lastSeenAt: newest, lastRunAt: ctx.now })
    .onConflictDoUpdate({
      target: [syncCheckpoints.connectionId, syncCheckpoints.scope, syncCheckpoints.scopeKey],
      set: { lastSeenAt: newest, lastRunAt: ctx.now },
    })
  await db.update(media).set({ lastCommentSyncAt: ctx.now }).where(eq(media.id, row.id))
  return eventIds
}

async function syncConversations(ctx: IngestContext, gateway: InstagramGateway, initial: boolean): Promise<string[]> {
  const { db, connection } = ctx
  const page = await gateway.listConversations({ limit: CONVERSATIONS_PER_SYNC })
  const ids = page.items.map((conversation) => conversation.id)
  const checkpoints =
    ids.length > 0
      ? await db
          .select()
          .from(syncCheckpoints)
          .where(
            and(
              eq(syncCheckpoints.connectionId, connection.id),
              eq(syncCheckpoints.scope, "messages"),
              inArray(syncCheckpoints.scopeKey, ids)
            )
          )
      : []
  const seen = new Map(checkpoints.map((row) => [row.scopeKey, row.lastSeenAt]))
  const eventIds: string[] = []

  for (const conversation of page.items.slice(0, initial ? 15 : CONVERSATIONS_PER_SYNC)) {
    const lastSeen = seen.get(conversation.id)
    // Unchanged since the last sync: no need to fetch its messages again.
    if (lastSeen && lastSeen.getTime() >= conversation.updatedTime.getTime()) continue
    const row = await upsertConversation(ctx, conversation)
    const messagePage = await gateway.getConversationMessages(conversation.id, { limit: MESSAGES_PER_CONVERSATION })
    eventIds.push(...(await ingestMessages(ctx, row, messagePage.items)))
    await db
      .insert(syncCheckpoints)
      .values({
        connectionId: connection.id,
        scope: "messages",
        scopeKey: conversation.id,
        lastSeenAt: conversation.updatedTime,
        lastRunAt: ctx.now,
      })
      .onConflictDoUpdate({
        target: [syncCheckpoints.connectionId, syncCheckpoints.scope, syncCheckpoints.scopeKey],
        set: { lastSeenAt: conversation.updatedTime, lastRunAt: ctx.now },
      })
  }
  return eventIds
}
