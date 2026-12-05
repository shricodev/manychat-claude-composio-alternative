import { eq } from "drizzle-orm"
import type { Database } from "@/db"
import { aiUsage, messages } from "@/db/schema"
import type { CommentRow, ConversationRow, WorkspaceRow } from "@/db/types"
import type { AiEngine, AiEngineKind, ThreadLine } from "@/lib/ai/types"
import { commentThread, postContextFor } from "@/lib/automations/context"
import { appendResourceLink, stripUnapprovedLinks } from "@/lib/automations/links"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { selectRelevantFaqs } from "@/lib/knowledge/retrieval"

export interface Suggestion {
  text: string
  needsOwner: boolean
  engine: AiEngineKind
}

/**
 * Drafts a reply for the owner to edit and send. The same link rules as automatic replies apply:
 * only approved resource links survive, and they are appended by the application.
 */
export async function suggestForThread(
  deps: { db: Database; resolveAi: (mode: "live" | "demo") => AiEngine },
  input: {
    workspace: WorkspaceRow
    comment?: CommentRow | null
    conversation?: ConversationRow | null
    hint?: string | null
    /** Keep this resource attached regardless of what the model picks. */
    fixedResourceId?: string | null
  }
): Promise<Suggestion> {
  const { db } = deps
  const { workspace, comment, conversation } = input
  const knowledge = await loadKnowledge(db, workspace.id)

  let text = ""
  let thread: ThreadLine[] = []
  if (comment) {
    text = comment.text
    thread = await commentThread(db, comment)
  } else if (conversation) {
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .orderBy(messages.sentAt)
    const usable = rows.filter((row) => row.deliveryState === "sent" && row.text?.trim())
    const lastInbound = [...usable].reverse().find((row) => row.direction === "inbound")
    text = lastInbound?.text ?? ""
    thread = usable
      .filter((row) => row.id !== lastInbound?.id)
      .slice(-10)
      .map((row) => ({ from: row.direction === "inbound" ? "customer" : "business", text: row.text ?? "" }))
  }

  const ai = deps.resolveAi(workspace.mode)
  const result = await ai.suggestReply({
    kind: comment ? "comment" : "dm",
    text,
    authorUsername: comment?.authorUsername ?? null,
    post: comment ? await postContextFor(db, comment.mediaId) : null,
    thread,
    business: knowledge.profile,
    faqs: selectRelevantFaqs(knowledge.faqs, [text, ...thread.slice(-3).map((line) => line.text)]),
    resources: knowledge.resources.map(({ id, name, description }) => ({ id, name, description })),
    voice: knowledge.voice,
    ownerHint: input.hint ?? null,
  })
  if (result.usage) {
    await db.insert(aiUsage).values({
      workspaceId: workspace.id,
      purpose: "suggest_reply",
      model: result.usage.model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    })
  }

  const approved = knowledge.resources.map((resource) => resource.url)
  let reply = stripUnapprovedLinks(result.value.text, approved).text
  const resourceId = input.fixedResourceId ?? result.value.resourceId
  const resource = resourceId ? knowledge.resources.find((entry) => entry.id === resourceId) : undefined
  if (comment && !input.fixedResourceId) {
    // Suggestions for a public comment never carry a link.
    reply = stripUnapprovedLinks(reply, []).text
  } else if (resource) {
    reply = appendResourceLink(reply, resource.url)
  }
  return { text: reply.trim(), needsOwner: result.value.needsOwner, engine: result.engine }
}
