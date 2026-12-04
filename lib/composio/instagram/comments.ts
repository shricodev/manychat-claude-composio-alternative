import type { z } from "zod"
import type { IgComment, Page, PageOptions, WriteResult } from "@/lib/instagram/types"
import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_TOOLS } from "../sessions"
import { clamp } from "./media"
import { parseToolData } from "./parse"
import { commentPageSchema, commentReplyResultSchema, nextCursor, type commentSchema } from "./schemas"

const REPLY_FIELDS = "id,text,username,timestamp,from,parent_id,hidden,like_count"
const COMMENT_FIELDS = `${REPLY_FIELDS},replies{${REPLY_FIELDS}}`

type RawComment = z.infer<typeof commentSchema>

function toComment(raw: RawComment): IgComment {
  return {
    id: raw.id,
    text: raw.text ?? "",
    username: raw.username ?? raw.from?.username ?? null,
    fromId: raw.from?.id ?? null,
    timestamp: raw.timestamp,
    parentId: raw.parent_id ?? null,
    hidden: raw.hidden ?? false,
    likeCount: raw.like_count ?? null,
    replies: (raw.replies?.data ?? []).map((reply) => toComment({ ...reply, replies: null })),
  }
}

/** Top-level comments on a post or reel, newest first, with their replies inlined. */
export async function getMediaComments(
  executor: ComposioExecutor,
  mediaId: string,
  options: PageOptions = {}
): Promise<Page<IgComment>> {
  const tool = INSTAGRAM_TOOLS.getMediaComments
  const { data, logId } = await executor.execute(
    tool,
    {
      ig_media_id: mediaId,
      fields: COMMENT_FIELDS,
      // Meta caps this edge at 50 per request regardless of the requested limit.
      limit: clamp(options.limit ?? 50, 1, 50),
      ...(options.after ? { after: options.after } : {}),
    },
    { write: false }
  )
  const page = parseToolData(commentPageSchema, data, { tool, logId })
  return { items: page.data.map(toComment), nextCursor: nextCursor(page.paging) }
}

export async function getCommentReplies(
  executor: ComposioExecutor,
  commentId: string,
  options: PageOptions = {}
): Promise<Page<IgComment>> {
  const tool = INSTAGRAM_TOOLS.getCommentReplies
  const { data, logId } = await executor.execute(
    tool,
    {
      ig_comment_id: commentId,
      fields: REPLY_FIELDS,
      limit: clamp(options.limit ?? 50, 1, 100),
      ...(options.after ? { after: options.after } : {}),
    },
    { write: false }
  )
  const page = parseToolData(commentPageSchema, data, { tool, logId })
  return { items: page.data.map(toComment), nextCursor: nextCursor(page.paging) }
}

/**
 * Publishes a public reply under an existing comment. This is not the same operation as posting a
 * new top-level comment on the media, which the app never does.
 */
export async function replyToComment(
  executor: ComposioExecutor,
  commentId: string,
  message: string
): Promise<WriteResult> {
  const tool = INSTAGRAM_TOOLS.postCommentReply
  const { data, logId } = await executor.execute(
    tool,
    { ig_comment_id: commentId, message },
    { write: true }
  )
  const result = parseToolData(commentReplyResultSchema, data, { tool, logId })
  return { externalId: result.id, logId }
}
