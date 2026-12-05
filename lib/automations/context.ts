import { and, asc, desc, eq, inArray, lt } from "drizzle-orm"
import type { Executor } from "@/db"
import { comments, media, messages } from "@/db/schema"
import type { AutomationRow, CommentRow, ConversationRow, MessageRow } from "@/db/types"
import type { EvaluationInput, PostContext, ThreadLine } from "@/lib/ai/types"
import type { KnowledgeBase } from "@/lib/knowledge/queries"
import { selectRelevantFaqs } from "@/lib/knowledge/retrieval"
import type { WorkspaceSettings } from "@/lib/workspace/settings"
import type { MatchableAutomation } from "./matcher"

const THREAD_LIMIT = 10

export function toMatchable(row: AutomationRow): MatchableAutomation {
  return {
    id: row.id,
    name: row.name,
    definition: row.definition,
    mode: row.mode,
    priority: row.priority,
    status: row.status,
    activatedAt: row.activatedAt,
    version: row.version,
    createdAt: row.createdAt,
  }
}

export async function postContextFor(db: Executor, mediaId: string): Promise<PostContext | null> {
  const [row] = await db.select().from(media).where(eq(media.id, mediaId))
  if (!row) return null
  return { caption: row.caption, kind: row.mediaProductType === "REELS" ? "reel" : "post" }
}

/** The public thread around a comment: its parent and earlier replies, oldest first. */
export async function commentThread(db: Executor, comment: CommentRow): Promise<ThreadLine[]> {
  const rootExternalId = comment.parentExternalId ?? comment.externalId
  const rows = await db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.connectionId, comment.connectionId),
        inArray(comments.deliveryState, ["sent"]),
        lt(comments.publishedAt, comment.publishedAt)
      )
    )
    .orderBy(desc(comments.publishedAt))
    .limit(40)
  return rows
    .filter((row) => row.externalId === rootExternalId || row.parentExternalId === rootExternalId)
    .slice(0, 6)
    .reverse()
    .map((row) => ({ from: row.isOwn ? "business" : "customer", text: row.text }))
}

/** Recent messages before the one being answered, oldest first. */
export async function conversationThread(
  db: Executor,
  conversation: ConversationRow,
  before: MessageRow
): Promise<ThreadLine[]> {
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversation.id),
        eq(messages.deliveryState, "sent"),
        lt(messages.sentAt, before.sentAt)
      )
    )
    .orderBy(desc(messages.sentAt))
    .limit(THREAD_LIMIT)
  return rows
    .filter((row) => row.text && row.text.trim().length > 0)
    .reverse()
    .map((row) => ({ from: row.direction === "inbound" ? "customer" : "business", text: row.text ?? "" }))
}

export async function ownRepliesTo(db: Executor, comment: CommentRow): Promise<number> {
  const rows = await db
    .select({ id: comments.id })
    .from(comments)
    .where(
      and(
        eq(comments.connectionId, comment.connectionId),
        eq(comments.parentExternalId, comment.parentExternalId ?? comment.externalId),
        eq(comments.isOwn, true)
      )
    )
    .orderBy(asc(comments.publishedAt))
  return rows.length
}

export interface EvaluationSubject {
  kind: "comment" | "dm"
  text: string
  authorUsername: string | null
  post: PostContext | null
  thread: ThreadLine[]
  completedActions: string[]
}

/**
 * Builds the model input from only what this decision needs: the candidate automations, the
 * resources those automations may share, and the FAQ entries related to the conversation.
 */
export function buildEvaluationInput(
  subject: EvaluationSubject,
  candidates: MatchableAutomation[],
  knowledge: KnowledgeBase,
  settings: WorkspaceSettings
): EvaluationInput {
  const allowedResources = new Set(candidates.flatMap((candidate) => candidate.definition.resourceIds))
  const usesKnowledge = candidates.some((candidate) => candidate.definition.useKnowledge)
  const recent = subject.thread.slice(-3).map((entry) => entry.text)
  return {
    kind: subject.kind,
    text: subject.text,
    authorUsername: subject.authorUsername,
    post: subject.post,
    thread: subject.thread,
    candidates: candidates.map(({ id, name, definition }) => ({ id, name, definition })),
    business: {
      name: knowledge.profile.name,
      description: knowledge.profile.description,
      website: knowledge.profile.website,
      contact: usesKnowledge ? knowledge.profile.contact : "",
      hours: usesKnowledge ? knowledge.profile.hours : "",
      offerings: usesKnowledge ? knowledge.profile.offerings : "",
      policies: usesKnowledge ? knowledge.profile.policies : "",
    },
    faqs: usesKnowledge
      ? selectRelevantFaqs(knowledge.faqs, [subject.text, ...recent]).map(({ question, answer }) => ({ question, answer }))
      : [],
    resources: knowledge.resources
      .filter((resource) => allowedResources.has(resource.id))
      .map(({ id, name, description }) => ({ id, name, description })),
    voice: {
      tone: knowledge.voice.tone,
      customInstructions: knowledge.voice.customInstructions,
      exampleReplies: knowledge.voice.exampleReplies,
      emojiUsage: knowledge.voice.emojiUsage,
      responseLength: knowledge.voice.responseLength,
      language: knowledge.voice.language,
      addressByName: knowledge.voice.addressByName,
    },
    completedActions: subject.completedActions,
    escalateUnknownQuestions: settings.escalateUnknownQuestions,
  }
}
