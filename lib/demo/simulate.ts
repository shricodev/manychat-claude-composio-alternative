import { randomUUID } from "node:crypto"
import { and, eq } from "drizzle-orm"
import type { Database } from "@/db"
import { comments, contacts, conversations, incomingEvents, media, messages } from "@/db/schema"
import type { ConnectionRow } from "@/db/types"

export interface SimulatedComment {
  kind: "comment"
  mediaId: string
  username: string
  text: string
  at: Date
}

export interface SimulatedMessage {
  kind: "dm"
  username: string
  text: string
  at: Date
}

/**
 * Adds a made-up incoming comment or DM to a demo workspace and returns the event to process.
 * Refuses anything but a demo connection, so a simulation can never be mixed into real data.
 */
export async function simulateInteraction(
  db: Database,
  connection: ConnectionRow,
  input: SimulatedComment | SimulatedMessage
): Promise<string> {
  if (connection.provider !== "demo") {
    throw new Error("Interactions can only be simulated in the demo workspace.")
  }
  const username = input.username.replace(/^@/, "").trim().toLowerCase() || "demo_visitor"
  const [contact] = await db
    .insert(contacts)
    .values({
      workspaceId: connection.workspaceId,
      connectionId: connection.id,
      externalId: `demo_user_${username}`,
      username,
      firstSeenAt: input.at,
      lastInteractionAt: input.at,
    })
    .onConflictDoUpdate({
      target: [contacts.connectionId, contacts.externalId],
      set: { lastInteractionAt: input.at },
    })
    .returning()

  if (input.kind === "comment") {
    const [post] = await db
      .select()
      .from(media)
      .where(and(eq(media.id, input.mediaId), eq(media.connectionId, connection.id)))
    if (!post) throw new Error("That post could not be found.")
    const externalId = `demo_comment_${randomUUID().slice(0, 12)}`
    const [comment] = await db
      .insert(comments)
      .values({
        workspaceId: connection.workspaceId,
        connectionId: connection.id,
        mediaId: post.id,
        externalId,
        contactId: contact.id,
        authorUsername: username,
        authorExternalId: contact.externalId,
        text: input.text,
        publishedAt: input.at,
        unread: true,
        lastActivityAt: input.at,
      })
      .returning()
    await db
      .update(media)
      .set({ commentsCount: (post.commentsCount ?? 0) + 1 })
      .where(eq(media.id, post.id))
    const [event] = await db
      .insert(incomingEvents)
      .values({
        workspaceId: connection.workspaceId,
        connectionId: connection.id,
        kind: "comment",
        source: "simulation",
        externalId,
        commentId: comment.id,
        occurredAt: input.at,
      })
      .returning()
    return event.id
  }

  const [conversation] = await db
    .insert(conversations)
    .values({
      workspaceId: connection.workspaceId,
      connectionId: connection.id,
      externalId: `demo_conversation_${username}`,
      contactId: contact.id,
      lastInboundAt: input.at,
      lastMessageAt: input.at,
      lastMessagePreview: input.text.slice(0, 140),
      unread: true,
    })
    .onConflictDoUpdate({
      target: [conversations.connectionId, conversations.externalId],
      set: { lastInboundAt: input.at, lastMessageAt: input.at, lastMessagePreview: input.text.slice(0, 140), unread: true },
    })
    .returning()
  const externalId = `demo_message_${randomUUID().slice(0, 12)}`
  const [message] = await db
    .insert(messages)
    .values({
      workspaceId: connection.workspaceId,
      conversationId: conversation.id,
      externalId,
      direction: "inbound",
      senderType: "customer",
      text: input.text,
      sentAt: input.at,
    })
    .returning()
  const [event] = await db
    .insert(incomingEvents)
    .values({
      workspaceId: connection.workspaceId,
      connectionId: connection.id,
      kind: "message",
      source: "simulation",
      externalId,
      messageId: message.id,
      conversationId: conversation.id,
      occurredAt: input.at,
    })
    .returning()
  return event.id
}
