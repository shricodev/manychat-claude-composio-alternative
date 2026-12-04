import { z } from "zod"

/** Instagram ids exceed Number.MAX_SAFE_INTEGER; they are always handled as strings. */
const id = z.union([z.string(), z.number()]).transform((value) => String(value))
const optionalText = z.string().nullish()
const optionalCount = z.number().nullish()
const timestamp = z.string().transform((value, ctx) => {
  // Meta returns offsets like +0000, which Date.parse does not accept on every runtime.
  const date = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"))
  if (Number.isNaN(date.getTime())) {
    ctx.addIssue({ code: "custom", message: `Invalid timestamp: ${value}` })
    return z.NEVER
  }
  return date
})

const paging = z
  .object({
    cursors: z.object({ after: z.string().nullish(), before: z.string().nullish() }).nullish(),
    next: z.string().nullish(),
  })
  .nullish()

function page<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item).default([]), paging })
}

export const profileSchema = z.object({
  id: id.nullish(),
  user_id: id.nullish(),
  username: z.string(),
  name: optionalText,
  account_type: optionalText,
  profile_picture_url: optionalText,
  followers_count: optionalCount,
  media_count: optionalCount,
})

export const mediaSchema = z.object({
  id,
  caption: optionalText,
  media_type: optionalText,
  media_product_type: optionalText,
  media_url: optionalText,
  thumbnail_url: optionalText,
  permalink: optionalText,
  timestamp,
  comments_count: optionalCount,
  like_count: optionalCount,
})
export const mediaPageSchema = page(mediaSchema)

const commentAuthor = z.object({ id: id.nullish(), username: optionalText }).nullish()

const replySchema = z.object({
  id,
  text: z.string().nullish(),
  username: optionalText,
  timestamp,
  from: commentAuthor,
  parent_id: id.nullish(),
  hidden: z.boolean().nullish(),
  like_count: optionalCount,
})

export const commentSchema = replySchema.extend({
  replies: z.object({ data: z.array(replySchema).default([]) }).nullish(),
})
export const commentPageSchema = page(commentSchema)

const participant = z.object({ id, username: optionalText })

export const conversationSchema = z.object({
  id,
  updated_time: timestamp,
  participants: z.object({ data: z.array(participant).default([]) }).nullish(),
})
export const conversationPageSchema = page(conversationSchema)

export const messageSchema = z.object({
  id,
  created_time: timestamp,
  message: z.string().nullish(),
  from: z.object({ id, username: optionalText }),
  to: z.object({ data: z.array(participant).default([]) }).nullish(),
  attachments: z.object({ data: z.array(z.unknown()).default([]) }).nullish(),
})
export const messagePageSchema = page(messageSchema)

export const commentReplyResultSchema = z.object({ id })
export const sendMessageResultSchema = z.object({
  message_id: id,
  recipient_id: id.nullish(),
})

export type RawPaging = z.infer<typeof paging>

/** Stop paging when Meta omits `next`; a cursor alone does not mean another page exists. */
export function nextCursor(value: RawPaging): string | null {
  if (!value?.next) return null
  return value.cursors?.after ?? null
}
