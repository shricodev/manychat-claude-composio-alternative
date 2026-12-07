import { and, desc, eq, ilike, inArray, isNotNull, or, type SQL } from "drizzle-orm"
import type { Database } from "@/db"
import {
  automations,
  comments,
  contacts,
  conversations,
  executionActions,
  executions,
  incomingEvents,
  media,
  messages,
} from "@/db/schema"
import type { ActionType } from "@/lib/automations/schema"
import {
  describePrivateReplyBlock,
  dmWindow,
  privateReplyEligibility,
} from "@/lib/instagram/eligibility"
import { keywordsOf } from "@/lib/knowledge/retrieval"
import { loadKnowledge } from "@/lib/knowledge/queries"

export const inboxFilters = ["all", "dms", "comments", "attention", "unread", "ai"] as const
export type InboxFilter = (typeof inboxFilters)[number]

export type ThreadState = "ai" | "human" | "attention" | "resolved" | "none"

export interface ThreadSummary {
  /** `d-<conversation id>` or `c-<comment id>`. */
  key: string
  kind: "dm" | "comment"
  username: string | null
  preview: string
  at: Date
  unread: boolean
  state: ThreadState
  attentionReason: string | null
}

export interface ThreadList {
  threads: ThreadSummary[]
  hasMore: boolean
}

export function parseThreadKey(
  key: string | undefined | null
): { kind: "dm" | "comment"; id: string } | null {
  if (!key) return null
  const match = /^([dc])-([0-9a-f-]{36})$/.exec(key)
  if (!match) return null
  return { kind: match[1] === "d" ? "dm" : "comment", id: match[2] }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

export async function listThreads(
  db: Database,
  workspaceId: string,
  options: { filter: InboxFilter; search: string; limit: number }
): Promise<ThreadList> {
  const { filter, limit } = options
  const search = options.search.trim()
  const pattern = search ? `%${escapeLike(search)}%` : null
  const threads: ThreadSummary[] = []
  let hasMore = false

  if (filter !== "comments") {
    const where: SQL[] = [eq(conversations.workspaceId, workspaceId)]
    if (filter === "attention") where.push(eq(conversations.status, "needs_review"))
    if (filter === "unread") where.push(eq(conversations.unread, true))
    if (filter === "ai") where.push(eq(conversations.handledBy, "ai"))
    if (pattern)
      where.push(
        or(ilike(contacts.username, pattern), ilike(conversations.lastMessagePreview, pattern))!
      )
    const rows = await db
      .select({ conversation: conversations, username: contacts.username })
      .from(conversations)
      .leftJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(...where))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(limit + 1)
    if (rows.length > limit) hasMore = true
    for (const { conversation, username } of rows.slice(0, limit)) {
      threads.push({
        key: `d-${conversation.id}`,
        kind: "dm",
        username,
        preview: conversation.lastMessagePreview ?? "",
        at: conversation.lastMessageAt,
        unread: conversation.unread,
        state:
          conversation.status === "needs_review"
            ? "attention"
            : conversation.status === "human_takeover"
              ? "human"
              : conversation.status === "resolved"
                ? "resolved"
                : conversation.handledBy === "ai"
                  ? "ai"
                  : "none",
        attentionReason: conversation.status === "needs_review" ? conversation.statusReason : null,
      })
    }
  }

  if (filter !== "dms") {
    const where: SQL[] = [eq(comments.workspaceId, workspaceId), eq(comments.isOwn, false)]
    if (filter === "attention") where.push(eq(comments.needsAttention, true))
    if (filter === "unread") where.push(eq(comments.unread, true))
    if (filter === "ai") where.push(eq(comments.handledBy, "ai"))
    if (pattern)
      where.push(or(ilike(comments.authorUsername, pattern), ilike(comments.text, pattern))!)
    const rows = await db
      .select()
      .from(comments)
      .where(and(...where))
      .orderBy(desc(comments.lastActivityAt))
      .limit(limit + 1)
    if (rows.length > limit) hasMore = true
    for (const comment of rows.slice(0, limit)) {
      threads.push({
        key: `c-${comment.id}`,
        kind: "comment",
        username: comment.authorUsername,
        preview: comment.text,
        at: comment.lastActivityAt,
        unread: comment.unread,
        state: comment.needsAttention
          ? "attention"
          : comment.handledBy === "ai"
            ? "ai"
            : comment.handledBy === "human"
              ? "human"
              : "none",
        attentionReason: comment.needsAttention ? comment.attentionReason : null,
      })
    }
  }

  threads.sort((a, b) => b.at.getTime() - a.at.getTime())
  if (threads.length > limit) hasMore = true
  return { threads: threads.slice(0, limit), hasMore }
}

export interface PendingAction {
  id: string
  type: Exclude<ActionType, "handoff">
  text: string
  /** Sent only after the previous action succeeds. */
  dependent: boolean
}

export interface PendingDraft {
  executionId: string
  automationName: string | null
  summary: string
  engine: "claude" | "demo"
  actions: PendingAction[]
}

export interface ThreadInsight {
  intent: string | null
  summary: string | null
  automationName: string | null
  outcome: string | null
}

export interface TimelineItem {
  id: string
  from: "customer" | "ai" | "owner" | "owner_native"
  text: string
  hasAttachments: boolean
  at: Date
  delivery: "sent" | "pending" | "failed" | "uncertain"
  failureReason: string | null
}

export interface RelatedPost {
  id: string
  caption: string | null
  thumbnailUrl: string | null
  permalink: string | null
  isReel: boolean
  publishedAt: Date
}

export interface KnowledgeHint {
  question: string
  answer: string
}

interface ThreadBase {
  key: string
  username: string | null
  optedOut: boolean
  pending: PendingDraft | null
  insight: ThreadInsight
  knowledge: KnowledgeHint[]
  lastInboundText: string | null
  lastInboundAt: Date | null
}

export interface DmThread extends ThreadBase {
  kind: "dm"
  conversationId: string
  status: "ai_active" | "human_takeover" | "needs_review" | "resolved"
  statusReason: string | null
  timeline: TimelineItem[]
  window: { open: boolean; expiresAt: Date | null }
  canReply: boolean
  replyBlockedReason: string | null
}

export interface CommentThread extends ThreadBase {
  kind: "comment"
  commentId: string
  text: string
  publishedAt: Date
  needsAttention: boolean
  attentionReason: string | null
  handledBy: "ai" | "human" | null
  post: RelatedPost | null
  replies: TimelineItem[]
  privateReply: {
    status: "none" | "claimed" | "sent" | "failed" | "uncertain"
    eligible: boolean
    blockedReason: string | null
    expiresAt: Date
  }
}

export type ThreadDetail = DmThread | CommentThread

async function pendingDraftFor(
  db: Database,
  workspaceId: string,
  target: { commentId?: string; conversationId?: string }
): Promise<PendingDraft | null> {
  const events = await db
    .select({ id: incomingEvents.id })
    .from(incomingEvents)
    .where(
      and(
        eq(incomingEvents.workspaceId, workspaceId),
        target.commentId
          ? eq(incomingEvents.commentId, target.commentId)
          : eq(incomingEvents.conversationId, target.conversationId!)
      )
    )
  if (events.length === 0) return null
  const [execution] = await db
    .select({ execution: executions, automationName: automations.name })
    .from(executions)
    .leftJoin(automations, eq(executions.automationId, automations.id))
    .where(
      and(
        eq(executions.workspaceId, workspaceId),
        eq(executions.status, "awaiting_approval"),
        inArray(
          executions.eventId,
          events.map((event) => event.id)
        )
      )
    )
    .orderBy(desc(executions.createdAt))
    .limit(1)
  if (!execution) return null
  const actions = await db
    .select()
    .from(executionActions)
    .where(
      and(
        eq(executionActions.executionId, execution.execution.id),
        eq(executionActions.status, "awaiting_approval")
      )
    )
    .orderBy(executionActions.sequence)
  if (actions.length === 0) return null
  return {
    executionId: execution.execution.id,
    automationName: execution.automationName,
    summary: execution.execution.decision.summary,
    engine: execution.execution.decision.engine,
    actions: actions
      .filter((action) => action.type !== "handoff")
      .map((action) => ({
        id: action.id,
        type: action.type as PendingAction["type"],
        text: action.text,
        dependent: action.dependsOnActionId !== null,
      })),
  }
}

async function insightFor(
  db: Database,
  workspaceId: string,
  target: { commentId?: string; conversationId?: string }
): Promise<ThreadInsight> {
  const [row] = await db
    .select({ execution: executions, automationName: automations.name })
    .from(executions)
    .innerJoin(incomingEvents, eq(executions.eventId, incomingEvents.id))
    .leftJoin(automations, eq(executions.automationId, automations.id))
    .where(
      and(
        eq(executions.workspaceId, workspaceId),
        target.commentId
          ? eq(incomingEvents.commentId, target.commentId)
          : eq(incomingEvents.conversationId, target.conversationId!)
      )
    )
    .orderBy(desc(executions.createdAt))
    .limit(1)
  if (!row) return { intent: null, summary: null, automationName: null, outcome: null }
  return {
    intent: row.execution.decision.intent,
    summary: row.execution.decision.summary,
    automationName: row.automationName,
    outcome: row.execution.outcome,
  }
}

async function knowledgeHints(
  db: Database,
  workspaceId: string,
  text: string | null
): Promise<KnowledgeHint[]> {
  if (!text) return []
  const query = keywordsOf(text)
  if (query.size === 0) return []
  const { faqs } = await loadKnowledge(db, workspaceId)
  return faqs
    .map((faq) => {
      const words = keywordsOf(`${faq.question} ${faq.answer}`)
      let score = 0
      for (const word of query) if (words.has(word)) score += 1
      return { faq, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ faq }) => ({ question: faq.question, answer: faq.answer }))
}

export async function getThread(
  db: Database,
  workspaceId: string,
  key: string,
  connection: { status: string } | null,
  now: Date
): Promise<ThreadDetail | null> {
  const parsed = parseThreadKey(key)
  if (!parsed) return null
  const connected = connection?.status === "active"

  if (parsed.kind === "dm") {
    const [row] = await db
      .select({ conversation: conversations, contact: contacts })
      .from(conversations)
      .leftJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(eq(conversations.id, parsed.id), eq(conversations.workspaceId, workspaceId)))
    if (!row) return null
    const { conversation, contact } = row
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .orderBy(desc(messages.sentAt))
      .limit(100)
    const timeline: TimelineItem[] = rows.reverse().map((message) => ({
      id: message.id,
      from: message.senderType,
      text: message.text ?? "",
      hasAttachments: message.hasAttachments,
      at: message.sentAt,
      delivery: message.deliveryState,
      failureReason: message.failureReason,
    }))
    const lastInbound = [...timeline].reverse().find((item) => item.from === "customer")
    const window = dmWindow(conversation.lastInboundAt, now)
    const recipientKnown = Boolean(contact && !contact.externalId.startsWith("username:"))
    const replyBlockedReason = !connected
      ? "Your Instagram connection needs attention before you can reply."
      : !recipientKnown
        ? "Instagram didn't share enough about this person to message them from here."
        : conversation.lastInboundAt === null
          ? lastInbound
            ? "This message arrived before replies were switched on for your account, so Instagram won't allow an answer from here. You can reply once they write again."
            : "They haven't replied yet. After a private message, Instagram only allows more messages once the person writes back."
          : !window.open
            ? "Instagram only allows replies within 24 hours of their last message. You can still reply from the Instagram app."
            : null
    return {
      kind: "dm",
      key,
      conversationId: conversation.id,
      username: contact?.username ?? null,
      optedOut: Boolean(contact?.optedOutAt),
      status: conversation.status,
      statusReason: conversation.statusReason,
      timeline,
      window,
      canReply: replyBlockedReason === null,
      replyBlockedReason,
      pending: await pendingDraftFor(db, workspaceId, { conversationId: conversation.id }),
      insight: await insightFor(db, workspaceId, { conversationId: conversation.id }),
      knowledge: await knowledgeHints(db, workspaceId, lastInbound?.text ?? null),
      lastInboundText: lastInbound?.text ?? null,
      lastInboundAt: conversation.lastInboundAt,
    }
  }

  const [row] = await db
    .select({ comment: comments, post: media, contact: contacts })
    .from(comments)
    .leftJoin(media, eq(comments.mediaId, media.id))
    .leftJoin(contacts, eq(comments.contactId, contacts.id))
    .where(
      and(
        eq(comments.id, parsed.id),
        eq(comments.workspaceId, workspaceId),
        eq(comments.isOwn, false)
      )
    )
  if (!row) return null
  const { comment, post, contact } = row
  const replyRows = await db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.connectionId, comment.connectionId),
        eq(comments.parentExternalId, comment.parentExternalId ?? comment.externalId),
        isNotNull(comments.parentExternalId)
      )
    )
    .orderBy(comments.publishedAt)
    .limit(50)
  const eligibility = privateReplyEligibility(comment, now)
  return {
    kind: "comment",
    key,
    commentId: comment.id,
    username: comment.authorUsername,
    optedOut: Boolean(contact?.optedOutAt),
    text: comment.text,
    publishedAt: comment.publishedAt,
    needsAttention: comment.needsAttention,
    attentionReason: comment.attentionReason,
    handledBy: comment.handledBy,
    post: post
      ? {
          id: post.id,
          caption: post.caption,
          thumbnailUrl: post.thumbnailUrl ?? post.mediaUrl,
          permalink: post.permalink,
          isReel: post.mediaProductType === "REELS",
          publishedAt: post.publishedAt,
        }
      : null,
    replies: replyRows
      .filter((reply) => reply.id !== comment.id)
      .map((reply) => ({
        id: reply.id,
        from: reply.isOwn ? reply.senderType : "customer",
        text: reply.text,
        hasAttachments: false,
        at: reply.publishedAt,
        delivery: reply.deliveryState,
        failureReason: reply.failureReason,
      })),
    privateReply: {
      status: comment.privateReplyStatus,
      eligible: eligibility.eligible && connected,
      blockedReason: !connected
        ? "Your Instagram connection needs attention before you can reply."
        : eligibility.blockedBy
          ? describePrivateReplyBlock(eligibility.blockedBy)
          : null,
      expiresAt: eligibility.expiresAt,
    },
    pending: await pendingDraftFor(db, workspaceId, { commentId: comment.id }),
    insight: await insightFor(db, workspaceId, { commentId: comment.id }),
    knowledge: await knowledgeHints(db, workspaceId, comment.text),
    lastInboundText: comment.text,
    lastInboundAt: comment.publishedAt,
  }
}

export async function attentionCount(db: Database, workspaceId: string): Promise<number> {
  const [dm] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, "needs_review"))
    )
    .limit(100)
    .then((rows) => [rows.length])
  const [comment] = await db
    .select({ id: comments.id })
    .from(comments)
    .where(
      and(
        eq(comments.workspaceId, workspaceId),
        eq(comments.needsAttention, true),
        eq(comments.isOwn, false)
      )
    )
    .limit(100)
    .then((rows) => [rows.length])
  return dm + comment
}
