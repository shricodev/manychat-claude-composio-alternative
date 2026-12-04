import type {
  IgConversation,
  IgMessage,
  Page,
  PageOptions,
  WriteResult,
} from "@/lib/instagram/types"
import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_TOOLS } from "../sessions"
import { clamp } from "./media"
import { parseToolData } from "./parse"
import {
  conversationPageSchema,
  messagePageSchema,
  nextCursor,
  sendMessageResultSchema,
} from "./schemas"

export async function listConversations(
  executor: ComposioExecutor,
  options: PageOptions = {}
): Promise<Page<IgConversation>> {
  const tool = INSTAGRAM_TOOLS.listConversations
  const { data, logId } = await executor.execute(
    tool,
    {
      fields: "id,updated_time,participants",
      limit: clamp(options.limit ?? 25, 1, 200),
      ...(options.after ? { after: options.after } : {}),
    },
    { write: false }
  )
  const page = parseToolData(conversationPageSchema, data, { tool, logId })
  return {
    items: page.data.map((conversation) => ({
      id: conversation.id,
      updatedTime: conversation.updated_time,
      participants: (conversation.participants?.data ?? []).map((participant) => ({
        id: participant.id,
        username: participant.username ?? null,
      })),
    })),
    nextCursor: nextCursor(page.paging),
  }
}

/** Newest messages first. Meta only returns details for the 20 most recent messages in a thread. */
export async function getConversationMessages(
  executor: ComposioExecutor,
  conversationId: string,
  options: PageOptions = {}
): Promise<Page<IgMessage>> {
  const tool = INSTAGRAM_TOOLS.listMessages
  const { data, logId } = await executor.execute(
    tool,
    {
      conversation_id: conversationId,
      fields: "id,from,to,message,created_time,attachments",
      limit: clamp(options.limit ?? 20, 1, 200),
      ...(options.after ? { after: options.after } : {}),
    },
    { write: false }
  )
  const page = parseToolData(messagePageSchema, data, { tool, logId })
  return {
    items: page.data.map((message) => ({
      id: message.id,
      createdTime: message.created_time,
      text: message.message && message.message.length > 0 ? message.message : null,
      fromId: message.from.id,
      fromUsername: message.from.username ?? null,
      toIds: (message.to?.data ?? []).map((recipient) => recipient.id),
      hasAttachments: (message.attachments?.data ?? []).length > 0,
    })),
    nextCursor: nextCursor(page.paging),
  }
}

/**
 * Replies inside an existing DM thread. `recipientId` must be the Instagram-scoped id of someone
 * who already messaged the account; this cannot start a conversation.
 */
export async function sendDirectMessage(
  executor: ComposioExecutor,
  recipientId: string,
  text: string
): Promise<WriteResult> {
  const tool = INSTAGRAM_TOOLS.sendTextMessage
  const { data, logId } = await executor.execute(
    tool,
    { recipient_id: recipientId, text },
    { write: true }
  )
  const result = parseToolData(sendMessageResultSchema, data, { tool, logId })
  return { externalId: result.message_id, logId }
}
