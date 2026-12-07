import { and, eq, gte, inArray, lte, sql } from "drizzle-orm"
import type { Database } from "@/db"
import {
  comments,
  contacts,
  conversations,
  executionActions,
  incomingEvents,
  messages,
  type EventSource,
} from "@/db/schema"
import type { ConnectionRow, ConversationRow, MediaRow } from "@/db/types"
import { handle, recordActivity } from "@/lib/activity/record"
import type { IgComment, IgConversation, IgMessage } from "./types"

/** How far apart an app-sent message and its copy in Instagram's listing may be. */
const SENT_MATCH_WINDOW_MS = 5 * 60 * 1000

export interface IngestContext {
  db: Database
  connection: ConnectionRow
  source: EventSource
  /** False during the first import, when history is stored but never acted on. */
  createEvents: boolean
  now: Date
}

function isOwnAuthor(connection: ConnectionRow, id: string | null, username: string | null): boolean {
  if (id && (id === connection.igAccountId || id === connection.igAppScopedId)) return true
  return Boolean(username && connection.username && username.toLowerCase() === connection.username.toLowerCase())
}

async function upsertContact(
  ctx: IngestContext,
  externalId: string | null,
  username: string | null,
  seenAt: Date
): Promise<string | null> {
  const key = externalId ?? (username ? `username:${username.toLowerCase()}` : null)
  if (!key) return null
  const [row] = await ctx.db
    .insert(contacts)
    .values({
      workspaceId: ctx.connection.workspaceId,
      connectionId: ctx.connection.id,
      externalId: key,
      username,
      firstSeenAt: seenAt,
      lastInteractionAt: seenAt,
    })
    .onConflictDoUpdate({
      target: [contacts.connectionId, contacts.externalId],
      set: {
        lastInteractionAt: sql`greatest(${contacts.lastInteractionAt}, ${seenAt.toISOString()}::timestamptz)`,
        ...(username ? { username } : {}),
      },
    })
    .returning({ id: contacts.id })
  return row.id
}

/**
 * Stores a comment (and any replies returned with it) once. Returns the ids of events created for
 * comments that are new, written by someone else, and seen after the first import.
 */
export async function ingestComment(
  ctx: IngestContext,
  mediaRow: MediaRow,
  comment: IgComment,
  parentExternalId: string | null = null
): Promise<string[]> {
  const { db, connection } = ctx
  const own = isOwnAuthor(connection, comment.fromId, comment.username)
  const contactId = own ? null : await upsertContact(ctx, comment.fromId, comment.username, comment.timestamp)
  const [inserted] = await db
    .insert(comments)
    .values({
      workspaceId: connection.workspaceId,
      connectionId: connection.id,
      mediaId: mediaRow.id,
      externalId: comment.id,
      parentExternalId: parentExternalId ?? comment.parentId,
      contactId,
      authorUsername: comment.username,
      authorExternalId: comment.fromId,
      text: comment.text,
      isOwn: own,
      // A reply that was not posted through the app was written by the owner in Instagram.
      senderType: own ? "owner_native" : "customer",
      publishedAt: comment.timestamp,
      unread: !own && ctx.createEvents,
      lastActivityAt: comment.timestamp,
    })
    .onConflictDoNothing({ target: [comments.connectionId, comments.externalId] })
    .returning({ id: comments.id })

  const eventIds: string[] = []
  if (inserted && !own && ctx.createEvents) {
    const [event] = await db
      .insert(incomingEvents)
      .values({
        workspaceId: connection.workspaceId,
        connectionId: connection.id,
        kind: "comment",
        source: ctx.source,
        externalId: comment.id,
        commentId: inserted.id,
        occurredAt: comment.timestamp,
      })
      .onConflictDoNothing({
        target: [incomingEvents.connectionId, incomingEvents.kind, incomingEvents.externalId],
      })
      .returning({ id: incomingEvents.id })
    if (event) eventIds.push(event.id)
  }
  if (inserted && own && (parentExternalId ?? comment.parentId)) {
    // An owner's reply settles the thread it belongs to.
    await db
      .update(comments)
      .set({ unread: false, lastActivityAt: comment.timestamp })
      .where(
        and(
          eq(comments.connectionId, connection.id),
          eq(comments.externalId, (parentExternalId ?? comment.parentId)!)
        )
      )
  }
  for (const reply of comment.replies) {
    eventIds.push(...(await ingestComment(ctx, mediaRow, reply, comment.id)))
  }
  return eventIds
}

export async function upsertConversation(ctx: IngestContext, conversation: IgConversation): Promise<ConversationRow> {
  const { db, connection } = ctx
  const other = conversation.participants.find(
    (participant) => !isOwnAuthor(connection, participant.id, participant.username)
  )
  const contactId = other ? await upsertContact(ctx, other.id, other.username, conversation.updatedTime) : null
  const [row] = await db
    .insert(conversations)
    .values({
      workspaceId: connection.workspaceId,
      connectionId: connection.id,
      externalId: conversation.id,
      contactId,
      lastMessageAt: conversation.updatedTime,
    })
    .onConflictDoUpdate({
      target: [conversations.connectionId, conversations.externalId],
      set: { ...(contactId ? { contactId } : {}) },
    })
    .returning()
  return row
}

/**
 * Stores the messages of one conversation. Outgoing messages the app did not send are the owner
 * replying from Instagram itself, which hands the conversation to them.
 */
export async function ingestMessages(
  ctx: IngestContext,
  conversation: ConversationRow,
  incoming: IgMessage[]
): Promise<string[]> {
  const { db, connection } = ctx
  const ordered = [...incoming].sort((a, b) => a.createdTime.getTime() - b.createdTime.getTime())
  if (ordered.length === 0) return []
  const known = await db
    .select({ externalId: messages.externalId })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversation.id),
        inArray(messages.externalId, ordered.map((message) => message.id))
      )
    )
  const knownIds = new Set(known.map((row) => row.externalId))
  const eventIds: string[] = []
  let nativeReply = false
  let lastInboundAt = conversation.lastInboundAt
  let unread = conversation.unread

  for (const message of ordered) {
    if (knownIds.has(message.id)) continue
    const outbound = isOwnAuthor(connection, message.fromId, message.fromUsername)
    if (outbound) {
      if (await linkAppSentMessage(ctx, conversation, message)) continue
      await db.insert(messages).values({
        workspaceId: connection.workspaceId,
        conversationId: conversation.id,
        externalId: message.id,
        direction: "outbound",
        senderType: "owner_native",
        text: message.text,
        hasAttachments: message.hasAttachments,
        sentAt: message.createdTime,
      })
      if (ctx.createEvents) {
        nativeReply = true
        unread = false
        await db
          .insert(incomingEvents)
          .values({
            workspaceId: connection.workspaceId,
            connectionId: connection.id,
            kind: "outgoing_message",
            source: ctx.source,
            externalId: message.id,
            conversationId: conversation.id,
            occurredAt: message.createdTime,
            status: "processed",
            processedAt: ctx.now,
          })
          .onConflictDoNothing()
      }
      continue
    }

    const [inserted] = await db
      .insert(messages)
      .values({
        workspaceId: connection.workspaceId,
        conversationId: conversation.id,
        externalId: message.id,
        direction: "inbound",
        senderType: "customer",
        text: message.text,
        hasAttachments: message.hasAttachments,
        sentAt: message.createdTime,
      })
      .onConflictDoNothing()
      .returning({ id: messages.id })
    if (!inserted) continue
    if (opensReplyWindow(connection, message.createdTime) && (!lastInboundAt || message.createdTime > lastInboundAt)) {
      lastInboundAt = message.createdTime
    }
    if (!ctx.createEvents) continue
    unread = true
    const [event] = await db
      .insert(incomingEvents)
      .values({
        workspaceId: connection.workspaceId,
        connectionId: connection.id,
        kind: "message",
        source: ctx.source,
        externalId: message.id,
        messageId: inserted.id,
        conversationId: conversation.id,
        occurredAt: message.createdTime,
      })
      .onConflictDoNothing({
        target: [incomingEvents.connectionId, incomingEvents.kind, incomingEvents.externalId],
      })
      .returning({ id: incomingEvents.id })
    if (event) eventIds.push(event.id)
  }

  const newest = ordered[ordered.length - 1]
  const takeover = nativeReply && conversation.status !== "human_takeover"
  await db
    .update(conversations)
    .set({
      lastInboundAt,
      unread,
      lastMessageAt: newest.createdTime,
      lastMessagePreview: (newest.text ?? (newest.hasAttachments ? "Sent an attachment" : "")).slice(0, 140),
      ...(takeover ? { status: "human_takeover" as const, statusReason: "native", handledBy: "human" as const } : {}),
    })
    .where(eq(conversations.id, conversation.id))
  if (takeover) {
    const [contact] = conversation.contactId
      ? await db.select({ username: contacts.username }).from(contacts).where(eq(contacts.id, conversation.contactId))
      : []
    await recordActivity(db, {
      workspaceId: connection.workspaceId,
      title: `You replied to ${handle(contact?.username)} in Instagram, so the assistant stepped back from that conversation`,
      status: "info",
      kind: "dm",
      contactUsername: contact?.username ?? null,
      detail: {},
    })
  }
  return eventIds
}

/**
 * Recognises an outgoing message as one the app sent, so its own replies are never mistaken for
 * the owner typing in Instagram. Matches by id first, then by identical text sent moments earlier.
 */
async function linkAppSentMessage(
  ctx: IngestContext,
  conversation: ConversationRow,
  message: IgMessage
): Promise<boolean> {
  const { db, connection } = ctx
  if (!message.text) return false
  const from = new Date(message.createdTime.getTime() - SENT_MATCH_WINDOW_MS)
  const to = new Date(message.createdTime.getTime() + SENT_MATCH_WINDOW_MS)

  const [sent] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversation.id),
        eq(messages.direction, "outbound"),
        inArray(messages.senderType, ["ai", "owner"]),
        eq(messages.text, message.text),
        gte(messages.sentAt, from),
        lte(messages.sentAt, to)
      )
    )
    .limit(1)
  if (sent) {
    await db.update(messages).set({ externalId: message.id }).where(eq(messages.id, sent.id))
    return true
  }

  // Private replies are sent against a comment, before the conversation is known to the app.
  const [action] = await db
    .select({ id: executionActions.id, approvedAt: executionActions.approvedAt })
    .from(executionActions)
    .where(
      and(
        eq(executionActions.connectionId, connection.id),
        eq(executionActions.type, "private_comment_reply"),
        inArray(executionActions.status, ["completed", "uncertain"]),
        eq(executionActions.text, message.text),
        gte(executionActions.updatedAt, from),
        lte(executionActions.updatedAt, to)
      )
    )
    .limit(1)
  if (!action) return false
  await db.insert(messages).values({
    workspaceId: connection.workspaceId,
    conversationId: conversation.id,
    externalId: message.id,
    direction: "outbound",
    senderType: "ai",
    text: message.text,
    actionId: action.id,
    sentAt: message.createdTime,
  })
  return true
}

/**
 * Instagram only lets the account answer a DM that arrived after it was subscribed to message
 * delivery, so earlier messages are stored as history without opening a reply window.
 */
function opensReplyWindow(connection: IngestContext["connection"], sentAt: Date): boolean {
  if (connection.provider === "demo") return true
  return connection.messagingEnabledAt !== null && sentAt.getTime() >= connection.messagingEnabledAt.getTime()
}
