import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import {
  aiUsage,
  automations,
  comments,
  contacts,
  conversations,
  drafts,
  executionActions,
  executions,
  incomingEvents,
  instagramConnections,
  messages,
  workspaces,
  type ActionTarget,
  type StoredDecision,
} from "@/db/schema"
import type { CommentRow, ConnectionRow, ContactRow, ConversationRow, EventRow, MessageRow, WorkspaceRow } from "@/db/types"
import { handle, recordActivity } from "@/lib/activity/record"
import type { Decision } from "@/lib/ai/schemas/decision"
import { AiUnavailableError, type AiEngineKind } from "@/lib/ai/types"
import { parseCapabilities } from "@/lib/instagram/capabilities"
import { dmWindow } from "@/lib/instagram/eligibility"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { log } from "@/lib/log"
import { parseWorkspaceSettings } from "@/lib/workspace/settings"
import {
  buildEvaluationInput,
  commentThread,
  conversationThread,
  ownRepliesTo,
  postContextFor,
  toMatchable,
  type EvaluationSubject,
} from "./context"
import type { EngineDeps } from "./deps"
import { runExecution } from "./executor"
import { findCandidates, type Interaction, type MatchableAutomation } from "./matcher"
import {
  MAX_EVENT_ATTEMPTS,
  SKIP_EXPLANATIONS,
  idempotencyKey,
  isOptOutMessage,
  preflight,
  retryDelayMs,
  type SkipReason,
} from "./policies"
import { validateDecision, type ValidatedDecision } from "./validator"

export type ProcessResult =
  | { status: "duplicate" }
  | { status: "skipped"; reason: SkipReason }
  | { status: "retry_scheduled" }
  | { status: "decided"; executionId: string; outcome: ValidatedDecision["outcome"] }

interface Subject {
  event: EventRow
  workspace: WorkspaceRow
  connection: ConnectionRow
  comment: CommentRow | null
  conversation: ConversationRow | null
  message: MessageRow | null
  contact: ContactRow | null
}

/**
 * Handles one inbound comment or DM from start to finish: claim, deterministic gates, automation
 * matching, one model call, policy validation, then execution or a draft for approval.
 */
export async function processEvent(deps: EngineDeps, eventId: string): Promise<ProcessResult> {
  const { db } = deps
  // Claim the event. A duplicate job, a webhook retry or a second worker finds nothing to claim.
  const [event] = await db
    .update(incomingEvents)
    .set({ status: "processing", attempts: sql`${incomingEvents.attempts} + 1` })
    .where(and(eq(incomingEvents.id, eventId), eq(incomingEvents.status, "pending")))
    .returning()
  if (!event) return { status: "duplicate" }
  if (event.kind !== "comment" && event.kind !== "message") return skip(deps, event, "not_actionable")

  const subject = await loadSubject(deps, event)
  if (!subject) return skip(deps, event, "not_actionable")
  const { workspace, connection, comment, conversation, message, contact } = subject
  const now = deps.now()
  const text = (comment?.text ?? message?.text ?? "").trim()
  const username = comment?.authorUsername ?? contact?.username ?? null

  if (event.kind === "message" && contact && !contact.optedOutAt && isOptOutMessage(text)) {
    await optOut(deps, subject, username)
    return skip(deps, event, "opted_out")
  }

  let superseded = false
  if (conversation && message) {
    const newer = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversation.id),
          eq(messages.direction, "inbound"),
          gt(messages.sentAt, message.sentAt)
        )
      )
      .limit(1)
    superseded = newer.length > 0
  }

  const blocked = preflight({
    automationPaused: workspace.automationPaused,
    connectionStatus: connection.status,
    isOwn: comment?.isOwn ?? message?.direction === "outbound",
    hasText: text.length > 0,
    contactOptedOut: Boolean(contact?.optedOutAt),
    conversation: conversation
      ? {
          status: conversation.status,
          statusReason: conversation.statusReason,
          superseded,
          windowOpen: dmWindow(conversation.lastInboundAt, now).open,
        }
      : undefined,
  })
  if (blocked) {
    if (blocked === "human_takeover") {
      await recordActivity(db, {
        workspaceId: workspace.id,
        title: `Left ${handle(username)}'s message for you because you're handling this conversation`,
        status: "skipped",
        kind: "dm",
        contactUsername: username,
        detail: { originalText: text, failureExplanation: SKIP_EXPLANATIONS.human_takeover },
      })
    }
    return skip(deps, event, blocked)
  }

  const interaction: Interaction = {
    kind: event.kind === "comment" ? "comment" : "dm",
    text,
    occurredAt: event.occurredAt,
    mediaId: comment?.mediaId ?? null,
  }
  const rows = await db
    .select()
    .from(automations)
    .where(
      and(
        eq(automations.workspaceId, workspace.id),
        eq(automations.status, "active"),
        eq(automations.triggerType, interaction.kind),
        isNull(automations.deletedAt)
      )
    )
  const candidates = findCandidates(rows.map(toMatchable), interaction)
  // No automation could apply, so the model is never asked.
  if (candidates.length === 0) return skip(deps, event, "no_automation")

  const knowledge = await loadKnowledge(db, workspace.id)
  const settings = parseWorkspaceSettings(workspace.settings)
  const evaluationSubject: EvaluationSubject = {
    kind: interaction.kind,
    text,
    authorUsername: username,
    post: comment ? await postContextFor(db, comment.mediaId) : null,
    thread: comment
      ? await commentThread(db, comment)
      : conversation && message
        ? await conversationThread(db, conversation, message)
        : [],
    completedActions: comment ? await completedFor(deps, comment) : [],
  }

  let decision: Decision
  let engine: AiEngineKind = "claude"
  try {
    const ai = deps.resolveAi(workspace.mode)
    engine = ai.kind
    const result = await ai.evaluateInteraction(buildEvaluationInput(evaluationSubject, candidates, knowledge, settings))
    decision = result.value
    if (result.usage) {
      await db.insert(aiUsage).values({
        workspaceId: workspace.id,
        purpose: "evaluate_interaction",
        model: result.usage.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      })
    }
  } catch (error) {
    const retryable = error instanceof AiUnavailableError && error.retryable
    if (retryable && event.attempts < MAX_EVENT_ATTEMPTS) {
      await db
        .update(incomingEvents)
        .set({ status: "pending", lastError: (error as Error).message })
        .where(eq(incomingEvents.id, event.id))
      await deps.scheduleEventRetry(event.id, retryDelayMs(event.attempts))
      return { status: "retry_scheduled" }
    }
    log.error("event.ai_failed", { workspaceId: workspace.id, eventId: event.id })
    // Without a decision the safe outcome is a person looking at it.
    decision = {
      intent: "unknown",
      category: "other",
      matchedAutomationId: candidates[0].id,
      outcome: "escalate",
      actions: [],
      summary: "The assistant could not evaluate this message, so it was left for you.",
    }
  }

  if (decision.category === "opt_out" && contact) await optOut(deps, subject, username)

  // Only the first private reply to a person carries the automation notice.
  const validated = validateDecision({
    decision,
    candidates,
    resources: knowledge.resources.map(({ id, name, url }) => ({ id, name, url })),
    settings,
    privateReplies: parseCapabilities(connection.capabilities).privateReplies,
    disclose: settings.discloseAutomation,
  })

  const executionId = await persistDecision(deps, subject, validated, engine, username, text)
  if (!executionId) return { status: "duplicate" }

  if (validated.outcome === "execute") await runExecution(deps, executionId)
  await db
    .update(incomingEvents)
    .set({ status: "processed", processedAt: deps.now(), lastError: null })
    .where(eq(incomingEvents.id, event.id))
  log.info("event.processed", {
    workspaceId: workspace.id,
    eventId: event.id,
    executionId,
    automationId: validated.automation?.id ?? null,
    outcome: validated.outcome,
  })
  return { status: "decided", executionId, outcome: validated.outcome }
}

async function loadSubject(deps: EngineDeps, event: EventRow): Promise<Subject | null> {
  const { db } = deps
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, event.workspaceId))
  const [connection] = await db
    .select()
    .from(instagramConnections)
    .where(eq(instagramConnections.id, event.connectionId))
  if (!workspace || !connection || connection.workspaceId !== workspace.id) return null

  const comment = event.commentId
    ? ((await db.select().from(comments).where(eq(comments.id, event.commentId)))[0] ?? null)
    : null
  const message = event.messageId
    ? ((await db.select().from(messages).where(eq(messages.id, event.messageId)))[0] ?? null)
    : null
  const conversationId = event.conversationId ?? message?.conversationId ?? null
  let conversation = conversationId
    ? ((await db.select().from(conversations).where(eq(conversations.id, conversationId)))[0] ?? null)
    : null
  if (event.kind === "comment" ? !comment : !message || !conversation) return null

  // A new message reopens a conversation the owner had marked resolved.
  if (conversation?.status === "resolved") {
    await db
      .update(conversations)
      .set({ status: "ai_active", statusReason: null })
      .where(eq(conversations.id, conversation.id))
    conversation = { ...conversation, status: "ai_active", statusReason: null }
  }
  const contactId = comment?.contactId ?? conversation?.contactId ?? null
  const contact = contactId
    ? ((await db.select().from(contacts).where(eq(contacts.id, contactId)))[0] ?? null)
    : null
  return { event, workspace, connection, comment, conversation, message, contact }
}

async function skip(deps: EngineDeps, event: EventRow, reason: SkipReason): Promise<ProcessResult> {
  await deps.db
    .update(incomingEvents)
    .set({ status: "skipped", skipReason: reason, processedAt: deps.now() })
    .where(eq(incomingEvents.id, event.id))
  log.info("event.skipped", { workspaceId: event.workspaceId, eventId: event.id, reason })
  return { status: "skipped", reason }
}

async function optOut(deps: EngineDeps, subject: Subject, username: string | null): Promise<void> {
  if (!subject.contact || subject.contact.optedOutAt) return
  await deps.db.update(contacts).set({ optedOutAt: deps.now() }).where(eq(contacts.id, subject.contact.id))
  await recordActivity(deps.db, {
    workspaceId: subject.workspace.id,
    title: `${handle(username)} asked not to be contacted, so automatic replies to them are off`,
    status: "info",
    kind: subject.event.kind === "comment" ? "comment" : "dm",
    contactUsername: username,
    detail: {},
  })
}

async function completedFor(deps: EngineDeps, comment: CommentRow): Promise<string[]> {
  const done: string[] = []
  if (comment.privateReplyStatus === "sent") done.push("A private message was already sent to this person for this comment.")
  if ((await ownRepliesTo(deps.db, comment)) > 0) done.push("The business has already replied publicly in this comment thread.")
  return done
}

/**
 * Stores the decision, its actions and any drafts in one transaction. Returns null when another
 * worker already recorded a decision for this event.
 */
async function persistDecision(
  deps: EngineDeps,
  subject: Subject,
  validated: ValidatedDecision,
  engine: AiEngineKind,
  username: string | null,
  originalText: string
): Promise<string | null> {
  const { event, workspace, connection, comment, conversation, contact } = subject
  const automation: MatchableAutomation | null = validated.automation
  const stored: StoredDecision = {
    intent: validated.intent,
    category: validated.category,
    summary: validated.summary,
    policyNotes: validated.notes,
    engine,
  }
  const target: ActionTarget = comment
    ? {
        commentId: comment.id,
        commentExternalId: comment.externalId,
        replyToExternalId: comment.parentExternalId ?? comment.externalId,
      }
    : { conversationId: conversation!.id, recipientExternalId: contact?.externalId }
  const kind = comment ? "comment" : "dm"

  const result = await deps.db.transaction(async (tx) => {
    const [execution] = await tx
      .insert(executions)
      .values({
        workspaceId: workspace.id,
        connectionId: connection.id,
        eventId: event.id,
        automationId: automation?.id ?? null,
        automationVersion: automation?.version ?? null,
        mode: automation?.mode ?? "review",
        outcome: validated.outcome,
        status:
          validated.outcome === "execute"
            ? "pending"
            : validated.outcome === "review"
              ? "awaiting_approval"
              : validated.outcome === "ignore"
                ? "skipped"
                : "completed",
        decision: stored,
        completedAt: validated.outcome === "escalate" || validated.outcome === "ignore" ? deps.now() : null,
      })
      .onConflictDoNothing({ target: executions.eventId })
      .returning()
    if (!execution) return null

    if (conversation) {
      // A newer message replaces any reply still waiting for approval in the same conversation.
      const stale = await tx
        .update(executionActions)
        .set({ status: "cancelled", errorMessage: "A newer message arrived before this was approved." })
        .where(
          and(
            eq(executionActions.connectionId, connection.id),
            eq(executionActions.status, "awaiting_approval"),
            sql`${executionActions.target}->>'conversationId' = ${conversation.id}`
          )
        )
        .returning({ id: executionActions.id, executionId: executionActions.executionId })
      if (stale.length > 0) {
        await tx.update(drafts).set({ status: "superseded", decidedAt: deps.now() }).where(inArray(drafts.actionId, stale.map((row) => row.id)))
        await tx.update(executions).set({ status: "cancelled", completedAt: deps.now() }).where(inArray(executions.id, stale.map((row) => row.executionId)))
      }
    }

    const inserted = new Map<string, string>()
    let dropped = 0
    for (const [sequence, action] of validated.actions.entries()) {
      const dependsOnActionId = action.dependsOn ? inserted.get(action.dependsOn) : undefined
      // A confirmation whose private reply was not created must not exist on its own.
      if (action.dependsOn && !dependsOnActionId) {
        dropped += 1
        continue
      }
      const [row] = await tx
        .insert(executionActions)
        .values({
          workspaceId: workspace.id,
          connectionId: connection.id,
          executionId: execution.id,
          sequence,
          type: action.type,
          text: action.text,
          fallbackText: action.fallbackText,
          resourceId: action.resourceId,
          target,
          dependsOnActionId: dependsOnActionId ?? null,
          status: action.requiresApproval ? "awaiting_approval" : "pending",
          idempotencyKey: idempotencyKey({
            connectionId: connection.id,
            kind: comment ? "comment" : "message",
            externalInteractionId: event.externalId,
            actionType: action.type,
          }),
        })
        // Someone already acted on this exact comment or message with this kind of reply.
        .onConflictDoNothing({ target: executionActions.idempotencyKey })
        .returning()
      if (!row) {
        dropped += 1
        continue
      }
      inserted.set(action.type, row.id)
      if (action.requiresApproval) {
        await tx.insert(drafts).values({
          workspaceId: workspace.id,
          actionId: row.id,
          executionId: execution.id,
          commentId: comment?.id ?? null,
          conversationId: conversation?.id ?? null,
          generatedText: action.text,
        })
      }
    }
    if (validated.actions.length > 0 && inserted.size === 0) {
      await tx.update(executions).set({ status: "skipped", completedAt: deps.now() }).where(eq(executions.id, execution.id))
    }
    return { executionId: execution.id, created: inserted.size, dropped }
  })
  if (!result) return null

  const { db } = deps
  const hasDrafts = validated.outcome === "review" && result.created > 0
  const escalated = validated.outcome === "escalate"
  if (comment) {
    await db
      .update(comments)
      .set({
        lastIntent: validated.intent,
        ...(escalated ? { needsAttention: true, attentionReason: "escalated" } : {}),
        ...(hasDrafts ? { needsAttention: true, attentionReason: "draft" } : {}),
      })
      .where(eq(comments.id, comment.id))
  }
  if (conversation) {
    await db
      .update(conversations)
      .set({
        lastIntent: validated.intent,
        ...(escalated ? { status: "needs_review" as const, statusReason: "escalated" } : {}),
        ...(hasDrafts ? { status: "needs_review" as const, statusReason: "draft" } : {}),
      })
      .where(eq(conversations.id, conversation.id))
  }

  const who = handle(username)
  const shared = {
    workspaceId: workspace.id,
    kind: kind as "comment" | "dm",
    automationId: automation?.id ?? null,
    automationName: automation?.name ?? null,
    executionId: result.executionId,
    contactUsername: username,
  }
  const detail = {
    originalText,
    intent: validated.intent,
    summary: validated.summary,
    failureExplanation: validated.notes.join(" ") || null,
    diagnostics: { event: event.id, execution: result.executionId, engine },
    simulated: connection.provider === "demo",
  }
  if (escalated) {
    await recordActivity(db, {
      ...shared,
      title: `A ${kind === "dm" ? "conversation with" : "comment from"} ${who} needs your attention`,
      status: "needs_attention",
      actionType: "handoff",
      detail,
    })
  } else if (hasDrafts) {
    await recordActivity(db, {
      ...shared,
      title: `Drafted a reply to ${who} for your approval`,
      status: "proposed",
      detail: { ...detail, responseText: validated.actions.map((action) => action.text).join("\n\n") },
    })
  } else if (validated.outcome === "ignore" || result.created === 0) {
    await recordActivity(db, {
      ...shared,
      title: `No reply needed for ${who}'s ${kind === "dm" ? "message" : "comment"}`,
      status: "skipped",
      detail,
    })
  }
  return result.executionId
}
