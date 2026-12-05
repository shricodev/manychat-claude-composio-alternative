import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm"
import {
  comments,
  contacts,
  conversations,
  executionActions,
  executions,
  instagramConnections,
  messages,
  resources,
  workspaces,
} from "@/db/schema"
import type { ActionRow, CommentRow, ConnectionRow, ConversationRow, ExecutionRow } from "@/db/types"
import { handle, recordActivity } from "@/lib/activity/record"
import { parseCapabilities, type CapabilityKey } from "@/lib/instagram/capabilities"
import { describePrivateReplyBlock, dmWindow, privateReplyEligibility } from "@/lib/instagram/eligibility"
import { describeInstagramError, toInstagramError, type InstagramError } from "@/lib/instagram/errors"
import type { InstagramGateway } from "@/lib/instagram/types"
import { log } from "@/lib/log"
import { parseWorkspaceSettings } from "@/lib/workspace/settings"
import type { EngineDeps } from "./deps"
import { MAX_ACTION_ATTEMPTS, retryDelayMs } from "./policies"
import { textProblem } from "./validator"

/** Meta's ceiling for private replies; the workspace limit can only be stricter. */
const PLATFORM_PRIVATE_REPLIES_PER_HOUR = 750
const RECONCILE_WINDOW_MS = 10 * 60 * 1000

type SendableType = Exclude<ActionRow["type"], "handoff">

const CAPABILITY_FOR: Record<SendableType, CapabilityKey> = {
  public_comment_reply: "replyToComments",
  private_comment_reply: "privateReplies",
  dm_reply: "sendMessages",
}

const NOUN: Record<SendableType, string> = {
  public_comment_reply: "a comment reply",
  private_comment_reply: "a private reply",
  dm_reply: "a message",
}

interface ActionContext {
  action: ActionRow
  execution: ExecutionRow
  connection: ConnectionRow
  comment: CommentRow | null
  conversation: ConversationRow | null
  username: string | null
  simulated: boolean
}

/**
 * Runs every runnable action of an execution in order, then settles the execution's status.
 * Safe to call repeatedly: each action is claimed with a conditional update before it is sent.
 */
export async function runExecution(deps: EngineDeps, executionId: string): Promise<void> {
  const pending = await deps.db
    .select({ id: executionActions.id })
    .from(executionActions)
    .where(
      and(
        eq(executionActions.executionId, executionId),
        inArray(executionActions.status, ["pending"])
      )
    )
    .orderBy(executionActions.sequence)
  for (const { id } of pending) await executeAction(deps, id)
  await settleExecution(deps, executionId)
}

/**
 * Sends one action through the Instagram gateway. Every rule that could have changed since the
 * decision was made (pause, takeover, connection, messaging window, one-private-reply-per-comment)
 * is checked again here, immediately before the write.
 */
export async function executeAction(deps: EngineDeps, actionId: string): Promise<void> {
  const { db } = deps
  // Claim: only one worker can move an action into `processing`.
  const [action] = await db
    .update(executionActions)
    .set({ status: "processing", attempts: sql`${executionActions.attempts} + 1` })
    .where(and(eq(executionActions.id, actionId), inArray(executionActions.status, ["pending", "retrying"])))
    .returning()
  if (!action || action.type === "handoff") return

  const [execution] = await db.select().from(executions).where(eq(executions.id, action.executionId))
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, action.workspaceId))
  const [connection] = await db
    .select()
    .from(instagramConnections)
    .where(eq(instagramConnections.id, action.connectionId))
  if (!execution || !workspace || !connection) {
    await db
      .update(executionActions)
      .set({
        status: "failed",
        errorCategory: "invalid_request",
        errorMessage: "The workspace or Instagram connection for this action no longer exists.",
      })
      .where(eq(executionActions.id, action.id))
    return
  }

  const comment = action.target.commentId
    ? ((await db.select().from(comments).where(eq(comments.id, action.target.commentId)))[0] ?? null)
    : null
  const conversation = action.target.conversationId
    ? ((await db.select().from(conversations).where(eq(conversations.id, action.target.conversationId)))[0] ?? null)
    : null
  const contactId = comment?.contactId ?? conversation?.contactId ?? null
  const contact = contactId ? (await db.select().from(contacts).where(eq(contacts.id, contactId)))[0] : undefined
  const context: ActionContext = {
    action,
    execution,
    connection,
    comment,
    conversation,
    username: comment?.authorUsername ?? contact?.username ?? null,
    simulated: connection.provider === "demo",
  }
  const type = action.type as SendableType
  const ownerApproved = action.approvedAt !== null
  const now = deps.now()

  if (workspace.automationPaused && !ownerApproved) {
    return finish(deps, context, { status: "skipped", errorCategory: "paused", errorMessage: "Automations were paused before this could be sent." })
  }
  if (connection.status !== "active") {
    return finish(deps, context, {
      status: "failed",
      errorCategory: "expired_connection",
      errorMessage: describeInstagramError("expired_connection"),
    })
  }
  if (contact?.optedOutAt && !ownerApproved) {
    return finish(deps, context, { status: "skipped", errorCategory: "opted_out", errorMessage: "This person asked not to be contacted." })
  }

  let text = action.text
  if (action.dependsOnActionId) {
    const [dependency] = await db
      .select()
      .from(executionActions)
      .where(eq(executionActions.id, action.dependsOnActionId))
    const state = dependency?.status ?? "failed"
    if (state === "uncertain") {
      return finish(deps, context, {
        status: "skipped",
        errorCategory: "dependency_uncertain",
        errorMessage: "Not posted because the private reply could not be confirmed as delivered.",
      })
    }
    if (state === "failed" || state === "skipped" || state === "cancelled") {
      if (!action.fallbackText) {
        return finish(deps, context, {
          status: "skipped",
          errorCategory: "dependency_failed",
          errorMessage: "Not posted because the private reply did not go through.",
        })
      }
      // The confirmation would be untrue, so the owner's fallback wording is used instead.
      text = action.fallbackText
      await db.update(executionActions).set({ text }).where(eq(executionActions.id, action.id))
      context.action = { ...action, text }
    } else if (state !== "completed") {
      // The action this one depends on has not finished; put it back untouched.
      await db
        .update(executionActions)
        .set({ status: "pending", attempts: sql`${executionActions.attempts} - 1` })
        .where(eq(executionActions.id, action.id))
      return
    }
  }

  let claimedPrivateReply = false
  if (type === "dm_reply") {
    if (!conversation || !action.target.recipientExternalId) {
      return finish(deps, context, { status: "failed", errorCategory: "invalid_request", errorMessage: "The conversation for this reply no longer exists." })
    }
    if (conversation.status === "human_takeover" && !ownerApproved) {
      return finish(deps, context, { status: "skipped", errorCategory: "human_takeover", errorMessage: "You took over this conversation before the reply was sent." })
    }
    if (!dmWindow(conversation.lastInboundAt, now).open) {
      return finish(deps, context, { status: "failed", errorCategory: "window_closed", errorMessage: describeInstagramError("window_closed") })
    }
  } else {
    if (!comment || !action.target.commentExternalId) {
      return finish(deps, context, { status: "failed", errorCategory: "invalid_request", errorMessage: "The comment for this reply no longer exists." })
    }
    if (comment.isOwn) {
      return finish(deps, context, { status: "skipped", errorCategory: "own_content", errorMessage: "This is your own comment." })
    }
    if (type === "private_comment_reply") {
      const eligibility = privateReplyEligibility(comment, now)
      if (!eligibility.eligible && eligibility.blockedBy) {
        return finish(deps, context, {
          status: eligibility.blockedBy === "too_old" ? "failed" : "skipped",
          errorCategory: eligibility.blockedBy === "too_old" ? "window_closed" : "private_reply_not_allowed",
          errorMessage: describePrivateReplyBlock(eligibility.blockedBy),
        })
      }
      // Meta allows one private reply per comment. This conditional update is the lock: whichever
      // worker or automation gets here second finds the status already changed.
      const claimed = await db
        .update(comments)
        .set({ privateReplyStatus: "claimed" })
        .where(and(eq(comments.id, comment.id), eq(comments.privateReplyStatus, "none")))
        .returning({ id: comments.id })
      if (claimed.length === 0) {
        return finish(deps, context, {
          status: "skipped",
          errorCategory: "private_reply_not_allowed",
          errorMessage: describePrivateReplyBlock("already_attempted"),
        })
      }
      claimedPrivateReply = true
    }
  }
  const releaseClaim = async () => {
    if (!claimedPrivateReply || !comment) return
    await db
      .update(comments)
      .set({ privateReplyStatus: "none" })
      .where(and(eq(comments.id, comment.id), eq(comments.privateReplyStatus, "claimed")))
  }

  if (!ownerApproved) {
    const settings = parseWorkspaceSettings(workspace.settings)
    const limit =
      type === "private_comment_reply"
        ? Math.min(settings.maxAutoRepliesPerHour, PLATFORM_PRIVATE_REPLIES_PER_HOUR)
        : settings.maxAutoRepliesPerHour
    const [{ sent }] = await db
      .select({ sent: sql<number>`count(*)::int` })
      .from(executionActions)
      .where(
        and(
          eq(executionActions.connectionId, connection.id),
          eq(executionActions.status, "completed"),
          isNull(executionActions.approvedAt),
          gte(executionActions.executedAt, new Date(now.getTime() - 60 * 60 * 1000))
        )
      )
    if (sent >= limit) {
      await releaseClaim()
      return finish(deps, context, {
        status: "skipped",
        errorCategory: "hourly_limit",
        errorMessage: `Your limit of ${limit} automatic replies per hour was reached. You can still reply yourself.`,
      })
    }
  }

  const problem = textProblem(type, text)
  if (problem) {
    await releaseClaim()
    return finish(deps, context, { status: "failed", errorCategory: "invalid_request", errorMessage: problem })
  }

  let gateway: InstagramGateway
  try {
    gateway = deps.resolveGateway(connection)
  } catch (error) {
    await releaseClaim()
    const failure = toInstagramError(error, true)
    return finish(deps, context, { status: "failed", errorCategory: failure.category, errorMessage: describeInstagramError(failure.category) })
  }

  try {
    const result =
      type === "dm_reply"
        ? await gateway.sendDirectMessage(action.target.recipientExternalId!, text)
        : type === "private_comment_reply"
          ? await gateway.sendPrivateCommentReply(action.target.commentExternalId!, text)
          : await gateway.replyToComment(action.target.replyToExternalId ?? action.target.commentExternalId!, text)
    await finish(deps, context, { status: "completed", externalId: result.externalId, composioLogId: result.logId })
  } catch (error) {
    const failure = toInstagramError(error, true)
    await handleFailure(deps, context, gateway, failure, releaseClaim)
  }
}

async function handleFailure(
  deps: EngineDeps,
  context: ActionContext,
  gateway: InstagramGateway,
  failure: InstagramError,
  releaseClaim: () => Promise<void>
): Promise<void> {
  const { action } = context
  if (failure.retryable && action.attempts < MAX_ACTION_ATTEMPTS) {
    // Instagram answered and refused, so nothing was sent and trying again cannot duplicate it.
    await releaseClaim()
    await deps.db
      .update(executionActions)
      .set({
        status: "retrying",
        errorCategory: failure.category,
        errorMessage: describeInstagramError(failure.category),
        composioLogId: failure.logId,
      })
      .where(eq(executionActions.id, action.id))
    log.warn("action.retry_scheduled", { actionId: action.id, attempt: action.attempts, category: failure.category })
    await deps.scheduleActionRetry(action.id, retryDelayMs(action.attempts))
    return
  }
  if (failure.uncertain) {
    // The request may have reached Instagram. Look for the message instead of sending it again.
    const found = await reconcile(context, gateway, deps.now()).catch(() => null)
    if (found) {
      await finish(deps, context, { status: "completed", externalId: found, composioLogId: failure.logId })
      return
    }
    await finish(deps, context, {
      status: "uncertain",
      errorCategory: "uncertain",
      errorMessage: describeInstagramError("uncertain"),
      composioLogId: failure.logId,
    })
    return
  }
  // A refusal is final for this automation run; the comment keeps a `failed` marker so no other
  // automation tries again, while the owner can still send one by hand.
  await finish(deps, context, {
    status: "failed",
    errorCategory: failure.category,
    errorMessage: describeInstagramError(failure.category),
    composioLogId: failure.logId,
  })
}

/** Searches the thread for a message identical to the one whose outcome is unknown. */
async function reconcile(context: ActionContext, gateway: InstagramGateway, now: Date): Promise<string | null> {
  const { action, comment, conversation, connection } = context
  const recent = (date: Date) => now.getTime() - date.getTime() < RECONCILE_WINDOW_MS
  if (action.type === "public_comment_reply" && comment) {
    const replies = await gateway.getCommentReplies(action.target.replyToExternalId ?? comment.externalId, { limit: 25 })
    const match = replies.items.find(
      (reply) => reply.text.trim() === action.text.trim() && recent(reply.timestamp) && reply.username === connection.username
    )
    return match?.id ?? null
  }
  if (action.type === "dm_reply" && conversation) {
    const page = await gateway.getConversationMessages(conversation.externalId, { limit: 10 })
    const match = page.items.find((message) => message.text?.trim() === action.text.trim() && recent(message.createdTime))
    return match?.id ?? null
  }
  // A private reply opens a conversation we cannot address by comment id, so it cannot be looked up.
  return null
}

interface Outcome {
  status: "completed" | "failed" | "skipped" | "uncertain"
  externalId?: string | null
  composioLogId?: string | null
  errorCategory?: string
  errorMessage?: string
}

async function finish(deps: EngineDeps, context: ActionContext, outcome: Outcome): Promise<void> {
  const { db } = deps
  const { action, comment, conversation, connection, username, simulated } = context
  const now = deps.now()
  const type = action.type as SendableType
  await db
    .update(executionActions)
    .set({
      status: outcome.status,
      externalId: outcome.externalId ?? null,
      composioLogId: outcome.composioLogId ?? action.composioLogId,
      errorCategory: outcome.errorCategory ?? null,
      errorMessage: outcome.errorMessage ?? null,
      executedAt: outcome.status === "completed" ? now : null,
    })
    .where(eq(executionActions.id, action.id))
  log.info("action.finished", {
    workspaceId: action.workspaceId,
    executionId: action.executionId,
    actionId: action.id,
    type,
    status: outcome.status,
    category: outcome.errorCategory ?? null,
    composioLogId: outcome.composioLogId ?? null,
  })
  const senderType = "ai" as const
  if (outcome.status === "completed") {
    await setCapability(deps, connection, CAPABILITY_FOR[type], "available")
    if (type === "public_comment_reply" && comment && outcome.externalId) {
      await db
        .insert(comments)
        .values({
          workspaceId: action.workspaceId,
          connectionId: action.connectionId,
          mediaId: comment.mediaId,
          externalId: outcome.externalId,
          parentExternalId: action.target.replyToExternalId ?? comment.externalId,
          authorUsername: connection.username,
          authorExternalId: connection.igAccountId,
          text: action.text,
          isOwn: true,
          senderType,
          actionId: action.id,
          publishedAt: now,
        })
        .onConflictDoNothing()
      await db
        .update(comments)
        .set({ handledBy: "ai", unread: false, lastActivityAt: now })
        .where(eq(comments.id, comment.id))
    }
    if (type === "private_comment_reply" && comment) {
      await db
        .update(comments)
        .set({ privateReplyStatus: "sent", privateReplyAt: now, handledBy: "ai", unread: false, lastActivityAt: now })
        .where(eq(comments.id, comment.id))
    }
    if (type === "dm_reply" && conversation) {
      await db.insert(messages).values({
        workspaceId: action.workspaceId,
        conversationId: conversation.id,
        externalId: outcome.externalId ?? null,
        direction: "outbound",
        senderType,
        text: action.text,
        deliveryState: "sent",
        actionId: action.id,
        sentAt: now,
      })
      await db
        .update(conversations)
        .set({ lastMessageAt: now, lastMessagePreview: action.text.slice(0, 140), handledBy: "ai", unread: false })
        .where(eq(conversations.id, conversation.id))
    }
  } else {
    if (type === "private_comment_reply" && comment && (outcome.status === "failed" || outcome.status === "uncertain")) {
      // Only attempts that reached the send step consume the single private reply.
      await db
        .update(comments)
        .set({ privateReplyStatus: outcome.status })
        .where(and(eq(comments.id, comment.id), eq(comments.privateReplyStatus, "claimed")))
    }
    if (type === "dm_reply" && conversation && (outcome.status === "failed" || outcome.status === "uncertain")) {
      await db.insert(messages).values({
        workspaceId: action.workspaceId,
        conversationId: conversation.id,
        direction: "outbound",
        senderType,
        text: action.text,
        deliveryState: outcome.status,
        failureReason: outcome.errorMessage ?? null,
        actionId: action.id,
        sentAt: now,
      })
    }
    if (outcome.errorCategory === "missing_permission") {
      await setCapability(deps, connection, CAPABILITY_FOR[type], "missing")
    }
    if (outcome.errorCategory === "expired_connection" && connection.status === "active") {
      await db
        .update(instagramConnections)
        .set({ status: "expired", statusReason: "Instagram rejected the saved authorization." })
        .where(eq(instagramConnections.id, connection.id))
      await recordActivity(db, {
        workspaceId: action.workspaceId,
        title: "Automations are on hold because the Instagram connection needs attention",
        status: "needs_attention",
        kind: "system",
        actionType: "connection",
        detail: { failureExplanation: describeInstagramError("expired_connection") },
      })
    }
  }

  const resourceName = action.resourceId
    ? (await db.select({ name: resources.name }).from(resources).where(eq(resources.id, action.resourceId)))[0]?.name
    : undefined
  const who = handle(username)
  const title =
    outcome.status === "completed"
      ? type === "private_comment_reply"
        ? `Sent ${resourceName ? `the ${resourceName.toLowerCase()}` : "a private reply"} to ${who}`
        : type === "public_comment_reply"
          ? `Replied to a comment from ${who}`
          : `Replied to ${who}'s message`
      : outcome.status === "uncertain"
        ? `Could not confirm whether ${NOUN[type]} to ${who} was delivered`
        : outcome.status === "skipped"
          ? `Did not send ${NOUN[type]} to ${who}`
          : `Could not send ${NOUN[type]} to ${who}`
  await recordActivity(db, {
    workspaceId: action.workspaceId,
    title,
    status: outcome.status,
    kind: type === "dm_reply" ? "dm" : "comment",
    actionType: type,
    automationId: context.execution.automationId,
    executionId: action.executionId,
    actionId: action.id,
    contactUsername: username,
    detail: {
      originalText: comment?.text ?? conversation?.lastMessagePreview ?? null,
      intent: context.execution.decision.intent,
      responseText: action.text,
      summary: context.execution.decision.summary,
      failureExplanation: outcome.errorMessage ?? null,
      diagnostics: {
        execution: action.executionId,
        action: action.id,
        instagramId: outcome.externalId ?? null,
        composioLog: outcome.composioLogId ?? null,
        errorCategory: outcome.errorCategory ?? null,
      },
      simulated,
    },
  })
}

async function setCapability(
  deps: EngineDeps,
  connection: ConnectionRow,
  key: CapabilityKey,
  state: "available" | "missing"
): Promise<void> {
  const current = parseCapabilities(connection.capabilities)
  if (current[key] === state) return
  await deps.db
    .update(instagramConnections)
    .set({ capabilities: { ...current, [key]: state } })
    .where(eq(instagramConnections.id, connection.id))
}

/** Derives the execution's status from its actions and updates the thread's attention flags. */
export async function settleExecution(deps: EngineDeps, executionId: string): Promise<void> {
  const { db } = deps
  const actions = await db.select().from(executionActions).where(eq(executionActions.executionId, executionId))
  if (actions.length === 0) return
  const has = (...statuses: ActionRow["status"][]) => actions.some((action) => statuses.includes(action.status))
  const all = (...statuses: ActionRow["status"][]) => actions.every((action) => statuses.includes(action.status))

  const status: ExecutionRow["status"] = has("awaiting_approval")
    ? "awaiting_approval"
    : has("pending", "processing", "retrying")
      ? "processing"
      : has("uncertain")
        ? "uncertain"
        : all("completed")
          ? "completed"
          : all("cancelled")
            ? "cancelled"
            : all("skipped", "cancelled")
              ? "skipped"
              : has("completed")
                ? "partial"
                : "failed"
  const settled = !["awaiting_approval", "processing"].includes(status)
  await db
    .update(executions)
    .set({ status, completedAt: settled ? deps.now() : null })
    .where(eq(executions.id, executionId))

  const target = actions[0].target
  const attention =
    status === "awaiting_approval" ? "draft" : status === "uncertain" ? "uncertain" : status === "failed" || status === "partial" ? "failed" : null
  if (target.commentId) {
    await db
      .update(comments)
      .set({ needsAttention: attention !== null, attentionReason: attention })
      .where(eq(comments.id, target.commentId))
  }
  if (target.conversationId) {
    const [conversation] = await db.select().from(conversations).where(eq(conversations.id, target.conversationId))
    if (!conversation || conversation.status === "human_takeover") return
    if (attention) {
      await db
        .update(conversations)
        .set({ status: "needs_review", statusReason: attention })
        .where(eq(conversations.id, conversation.id))
    } else if (conversation.status === "needs_review" && conversation.statusReason !== "escalated") {
      await db
        .update(conversations)
        .set({ status: "ai_active", statusReason: null })
        .where(eq(conversations.id, conversation.id))
    }
  }
}
