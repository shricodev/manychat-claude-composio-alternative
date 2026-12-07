import { randomUUID } from "node:crypto"
import { and, asc, desc, eq, isNull } from "drizzle-orm"
import type { Database } from "@/db"
import { comments, contacts, conversations, media, messages } from "@/db/schema"
import type { ConnectionRow } from "@/db/types"
import type { IgComment, IgMediaType, InstagramGateway } from "@/lib/instagram/types"

const demoId = (prefix: string) => `demo_${prefix}_${randomUUID().slice(0, 12)}`

/**
 * Simulated Instagram for demo workspaces. Reads come from the seeded rows; writes only mint an id
 * and report success. It holds no Composio client, so it has no way to reach a real account.
 */
export function createDemoGateway(db: Database, connection: ConnectionRow): InstagramGateway {
  const toComment = (row: typeof comments.$inferSelect): IgComment => ({
    id: row.externalId,
    text: row.text,
    username: row.authorUsername,
    fromId: row.authorExternalId,
    timestamp: row.publishedAt,
    parentId: row.parentExternalId,
    hidden: false,
    likeCount: null,
    replies: [],
  })

  return {
    kind: "demo",
    async getProfile() {
      return {
        id: connection.igAppScopedId ?? "demo_app_scoped",
        userId: connection.igAccountId ?? "demo_account",
        username: connection.username ?? "demo",
        name: connection.displayName,
        accountType: connection.accountType ?? "MEDIA_CREATOR",
        profilePictureUrl: connection.profilePictureUrl,
        followersCount: null,
        mediaCount: null,
      }
    },
    async listMedia() {
      const rows = await db
        .select()
        .from(media)
        .where(eq(media.connectionId, connection.id))
        .orderBy(desc(media.publishedAt))
      return {
        items: rows.map((row) => ({
          id: row.externalId,
          caption: row.caption,
          mediaType: row.mediaType as IgMediaType,
          mediaProductType: row.mediaProductType,
          mediaUrl: row.mediaUrl,
          thumbnailUrl: row.thumbnailUrl,
          permalink: row.permalink,
          timestamp: row.publishedAt,
          commentsCount: row.commentsCount,
          likeCount: row.likeCount,
        })),
        nextCursor: null,
      }
    },
    async getMediaComments(mediaId) {
      const rows = await db
        .select({ comment: comments })
        .from(comments)
        .innerJoin(media, eq(comments.mediaId, media.id))
        .where(
          and(
            eq(comments.connectionId, connection.id),
            eq(media.externalId, mediaId),
            isNull(comments.parentExternalId)
          )
        )
        .orderBy(desc(comments.publishedAt))
      return { items: rows.map((row) => toComment(row.comment)), nextCursor: null }
    },
    async getCommentReplies(commentId) {
      const rows = await db
        .select()
        .from(comments)
        .where(and(eq(comments.connectionId, connection.id), eq(comments.parentExternalId, commentId)))
        .orderBy(asc(comments.publishedAt))
      return { items: rows.map(toComment), nextCursor: null }
    },
    async replyToComment() {
      return { externalId: demoId("comment"), logId: null }
    },
    async listConversations() {
      const rows = await db
        .select({ conversation: conversations, contact: contacts })
        .from(conversations)
        .leftJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.connectionId, connection.id))
        .orderBy(desc(conversations.lastMessageAt))
      return {
        items: rows.map((row) => ({
          id: row.conversation.externalId,
          updatedTime: row.conversation.lastMessageAt,
          participants: row.contact
            ? [{ id: row.contact.externalId, username: row.contact.username }]
            : [],
        })),
        nextCursor: null,
      }
    },
    async getConversationMessages(conversationId) {
      const rows = await db
        .select({ message: messages })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .where(and(eq(conversations.connectionId, connection.id), eq(conversations.externalId, conversationId)))
        .orderBy(desc(messages.sentAt))
      return {
        items: rows.map(({ message }) => ({
          id: message.externalId ?? message.id,
          createdTime: message.sentAt,
          text: message.text,
          fromId: message.direction === "outbound" ? (connection.igAccountId ?? "demo_account") : "customer",
          fromUsername: null,
          toIds: [],
          hasAttachments: message.hasAttachments,
        })),
        nextCursor: null,
      }
    },
    async sendDirectMessage() {
      return { externalId: demoId("message"), logId: null }
    },
    async sendPrivateCommentReply(commentId, text) {
      const externalId = demoId("message")
      // On Instagram a private reply opens a DM thread with the commenter. There is no Instagram
      // here, so the simulated thread is created directly.
      const [comment] = await db
        .select()
        .from(comments)
        .where(and(eq(comments.connectionId, connection.id), eq(comments.externalId, commentId)))
      if (comment?.contactId) {
        const sentAt = new Date(Math.max(Date.now(), comment.publishedAt.getTime() + 1000))
        const [conversation] = await db
          .insert(conversations)
          .values({
            workspaceId: connection.workspaceId,
            connectionId: connection.id,
            externalId: `demo_conversation_${comment.authorUsername ?? comment.contactId}`,
            contactId: comment.contactId,
            lastMessageAt: sentAt,
            lastMessagePreview: text.slice(0, 140),
            handledBy: "ai",
          })
          .onConflictDoUpdate({
            target: [conversations.connectionId, conversations.externalId],
            set: { lastMessageAt: sentAt, lastMessagePreview: text.slice(0, 140) },
          })
          .returning()
        await db.insert(messages).values({
          workspaceId: connection.workspaceId,
          conversationId: conversation.id,
          externalId,
          direction: "outbound",
          senderType: "ai",
          text,
          sentAt,
        })
      }
      return { externalId, logId: null, recipientId: comment?.authorExternalId ?? null }
    },
    async enableMessageDelivery() {},
    async getConnectionStatus() {
      return { state: "active", reason: null }
    },
  }
}
