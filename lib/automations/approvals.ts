import { and, eq, inArray } from "drizzle-orm"
import { comments, contacts, conversations, drafts, executionActions, executions, resources, workspaces } from "@/db/schema"
import type { ActionRow } from "@/db/types"
import { handle, recordActivity } from "@/lib/activity/record"
import { suggestForThread } from "@/lib/inbox/suggest"
import type { EngineDeps } from "./deps"
import { runExecution, settleExecution } from "./executor"
import { AUTOMATION_DISCLOSURE, textProblem } from "./validator"

export type ApprovalResult = { ok: true } | { ok: false; error: string }

interface Scope {
  workspaceId: string
  executionId: string
}

async function awaitingActions(deps: EngineDeps, scope: Scope): Promise<ActionRow[]> {
  // Scoped by workspace: an execution id from another workspace finds nothing.
  return deps.db
    .select()
    .from(executionActions)
    .where(
      and(
        eq(executionActions.executionId, scope.executionId),
        eq(executionActions.workspaceId, scope.workspaceId),
        eq(executionActions.status, "awaiting_approval")
      )
    )
    .orderBy(executionActions.sequence)
}

async function usernameFor(deps: EngineDeps, action: ActionRow): Promise<string | null> {
  if (action.target.commentId) {
    const [row] = await deps.db
      .select({ username: comments.authorUsername })
      .from(comments)
      .where(eq(comments.id, action.target.commentId))
    return row?.username ?? null
  }
  if (action.target.conversationId) {
    const [row] = await deps.db
      .select({ username: contacts.username })
      .from(conversations)
      .leftJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(eq(conversations.id, action.target.conversationId))
    return row?.username ?? null
  }
  return null
}

/**
 * The only path from `awaiting_approval` to a send. Edited text replaces the draft; the owner's
 * approval is recorded on each action, which is what lets it through a global pause.
 */
export async function approveExecution(
  deps: EngineDeps,
  scope: Scope & { edits?: Record<string, string> }
): Promise<ApprovalResult> {
  const actions = await awaitingActions(deps, scope)
  if (actions.length === 0) return { ok: false, error: "Nothing here is waiting for approval." }

  const finalText = new Map<string, string>()
  for (const action of actions) {
    const text = (scope.edits?.[action.id] ?? action.text).trim()
    const problem = textProblem(action.type as Exclude<ActionRow["type"], "handoff">, text)
    if (problem) return { ok: false, error: problem }
    finalText.set(action.id, text)
  }

  const now = deps.now()
  let approved = 0
  for (const action of actions) {
    const text = finalText.get(action.id)!
    const updated = await deps.db
      .update(executionActions)
      .set({ status: "pending", approvedAt: now, text })
      .where(and(eq(executionActions.id, action.id), eq(executionActions.status, "awaiting_approval")))
      .returning({ id: executionActions.id })
    if (updated.length === 0) continue
    approved += 1
    await deps.db
      .update(drafts)
      .set({ status: "approved", decidedAt: now, editedText: text !== action.text ? text : null })
      .where(eq(drafts.actionId, action.id))
  }
  if (approved === 0) return { ok: false, error: "This was already approved or rejected." }

  await recordActivity(deps.db, {
    workspaceId: scope.workspaceId,
    title: `You approved a reply to ${handle(await usernameFor(deps, actions[0]))}`,
    status: "approved",
    kind: actions[0].type === "dm_reply" ? "dm" : "comment",
    executionId: scope.executionId,
    contactUsername: await usernameFor(deps, actions[0]),
    detail: { responseText: [...finalText.values()].join("\n\n") },
  })
  await runExecution(deps, scope.executionId)
  return { ok: true }
}

export async function rejectExecution(deps: EngineDeps, scope: Scope): Promise<ApprovalResult> {
  const actions = await awaitingActions(deps, scope)
  if (actions.length === 0) return { ok: false, error: "Nothing here is waiting for approval." }
  const ids = actions.map((action) => action.id)
  const now = deps.now()
  await deps.db
    .update(executionActions)
    .set({ status: "cancelled", errorMessage: "You rejected this draft." })
    .where(and(inArray(executionActions.id, ids), eq(executionActions.status, "awaiting_approval")))
  await deps.db.update(drafts).set({ status: "rejected", decidedAt: now }).where(inArray(drafts.actionId, ids))
  await settleExecution(deps, scope.executionId)
  await recordActivity(deps.db, {
    workspaceId: scope.workspaceId,
    title: `You rejected a drafted reply to ${handle(await usernameFor(deps, actions[0]))}`,
    status: "info",
    kind: actions[0].type === "dm_reply" ? "dm" : "comment",
    executionId: scope.executionId,
    contactUsername: await usernameFor(deps, actions[0]),
    detail: { responseText: actions.map((action) => action.text).join("\n\n") },
  })
  return { ok: true }
}

/** Rewrites the drafts of an execution in place; nothing is sent. */
export async function regenerateExecution(
  deps: EngineDeps,
  scope: Scope & { hint?: string | null }
): Promise<ApprovalResult> {
  const actions = await awaitingActions(deps, scope)
  if (actions.length === 0) return { ok: false, error: "Nothing here is waiting for approval." }
  const [workspace] = await deps.db.select().from(workspaces).where(eq(workspaces.id, scope.workspaceId))
  const [execution] = await deps.db.select().from(executions).where(eq(executions.id, scope.executionId))
  if (!workspace || !execution) return { ok: false, error: "This draft no longer exists." }

  for (const action of actions) {
    const comment = action.target.commentId
      ? (await deps.db.select().from(comments).where(eq(comments.id, action.target.commentId)))[0]
      : undefined
    const conversation = action.target.conversationId
      ? (await deps.db.select().from(conversations).where(eq(conversations.id, action.target.conversationId)))[0]
      : undefined
    const resource = action.resourceId
      ? (await deps.db.select().from(resources).where(eq(resources.id, action.resourceId)))[0]
      : undefined
    const purpose =
      action.type === "private_comment_reply"
        ? `Write a short private message to the commenter${resource ? ` introducing the ${resource.name}; the link is added after your text` : ""}.`
        : action.dependsOnActionId
          ? "Write a short public reply letting them know what they asked for was sent to their private messages."
          : null
    const suggestion = await suggestForThread(deps, {
      workspace,
      comment,
      conversation,
      hint: [purpose, scope.hint, "Word it differently from the previous draft."].filter(Boolean).join(" "),
      fixedResourceId: action.type === "public_comment_reply" ? null : action.resourceId,
    })
    let text = suggestion.text
    if (action.type === "private_comment_reply" && action.text.endsWith(AUTOMATION_DISCLOSURE)) {
      text = `${text}\n\n${AUTOMATION_DISCLOSURE}`
    }
    if (!text || textProblem(action.type as Exclude<ActionRow["type"], "handoff">, text)) continue
    await deps.db
      .update(executionActions)
      .set({ text })
      .where(and(eq(executionActions.id, action.id), eq(executionActions.status, "awaiting_approval")))
    await deps.db.update(drafts).set({ generatedText: text }).where(eq(drafts.actionId, action.id))
  }
  return { ok: true }
}
