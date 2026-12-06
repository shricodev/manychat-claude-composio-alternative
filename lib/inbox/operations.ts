import { and, eq, inArray } from "drizzle-orm"
import {
  comments,
  contacts,
  conversations,
  executions,
  incomingEvents,
  instagramConnections,
  messages,
} from "@/db/schema"
import type { CommentRow, ConnectionRow, ConversationRow, WorkspaceRow } from "@/db/types"
import { handle, recordActivity } from "@/lib/activity/record"
import { rejectExecution } from "@/lib/automations/approvals"
import type { EngineDeps } from "@/lib/automations/deps"
import { textProblem } from "@/lib/automations/validator"
import { parseCapabilities, type CapabilityKey } from "@/lib/instagram/capabilities"
import { describePrivateReplyBlock, dmWindow, privateReplyEligibility } from "@/lib/instagram/eligibility"
import { describeInstagramError, toInstagramError } from "@/lib/instagram/errors"
import { log } from "@/lib/log"
import { parseThreadKey } from "./queries"

export type ReplyChannel = "dm" | "public" | "private"
export type OperationResult = { ok: true } | { ok: false; error: string }

const fail = (error: string): OperationResult => ({ ok: false, error })

async function activeConnection(deps: EngineDeps, connectionId: string): Promise<ConnectionRow | null> {
  const [connection] = await deps.db.select().from(instagramConnections).where(eq(instagramConnections.id, connectionId))
  return connection?.status === "active" ? connection : null
}

/** Drafts still waiting on this thread are withdrawn once the owner answers it themselves. */
async function withdrawDrafts(
  deps: EngineDeps,
  workspaceId: string,
  target: { commentId?: string; conversationId?: string }
) {
  const rows = await deps.db
    .select({ id: executions.id })
    .from(executions)
    .innerJoin(incomingEvents, eq(executions.eventId, incomingEvents.id))
    .where(
      and(
        eq(executions.workspaceId, workspaceId),
        eq(executions.status, "awaiting_approval"),
        target.commentId
          ? eq(incomingEvents.commentId, target.commentId)
          : eq(incomingEvents.conversationId, target.conversationId!)
      )
    )
  for (const row of rows) await rejectExecution(deps, { workspaceId, executionId: row.id })
}

async function noteCapability(deps: EngineDeps, connection: ConnectionRow, key: CapabilityKey, state: "available" | "missing") {
  const current = parseCapabilities(connection.capabilities)
  if (current[key] === state) return
  await deps.db
    .update(instagramConnections)
    .set({ capabilities: { ...current, [key]: state } })
    .where(eq(instagramConnections.id, connection.id))
}

/**
 * Sends a reply the owner wrote. It goes through the same gateway and the same Instagram rules as
 * automated replies, and a reply in a DM hands that conversation to the owner.
 */
export async function sendManualReply(
  deps: EngineDeps,
  workspace: WorkspaceRow,
  input: { threadKey: string; text: string; channel: ReplyChannel }
): Promise<OperationResult> {
  const parsed = parseThreadKey(input.threadKey)
  const text = input.text.trim()
  if (!parsed) return fail("This conversation could not be found.")
  if (!text) return fail("Write a reply first.")

  if (parsed.kind === "dm") {
    if (input.channel !== "dm") return fail("This conversation only supports direct messages.")
    const [row] = await deps.db
      .select({ conversation: conversations, contact: contacts })
      .from(conversations)
      .leftJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(eq(conversations.id, parsed.id), eq(conversations.workspaceId, workspace.id)))
    if (!row) return fail("This conversation could not be found.")
    return sendDm(deps, workspace, row.conversation, row.contact, text)
  }

  const [comment] = await deps.db
    .select()
    .from(comments)
    .where(and(eq(comments.id, parsed.id), eq(comments.workspaceId, workspace.id), eq(comments.isOwn, false)))
  if (!comment) return fail("This comment could not be found.")
  if (input.channel === "public") return sendPublicReply(deps, workspace, comment, text)
  if (input.channel === "private") return sendPrivateReply(deps, workspace, comment, text)
  return fail("Choose a public or private reply for a comment.")
}

async function sendDm(
  deps: EngineDeps,
  workspace: WorkspaceRow,
  conversation: ConversationRow,
  contact: { externalId: string; username: string | null } | null,
  text: string
): Promise<OperationResult> {
  const problem = textProblem("dm_reply", text)
  if (problem) return fail(problem)
  const connection = await activeConnection(deps, conversation.connectionId)
  if (!connection) return fail("Your Instagram connection needs attention before you can reply.")
  if (!contact || contact.externalId.startsWith("username:")) {
    return fail("Instagram didn't share enough about this person to message them from here.")
  }
  const now = deps.now()
  if (!dmWindow(conversation.lastInboundAt, now).open) {
    return fail("Instagram only allows replies within 24 hours of their last message.")
  }

  const simulated = connection.provider === "demo"
  const takeOver = {
    status: "human_takeover" as const,
    statusReason: "owner",
    handledBy: "human" as const,
    unread: false,
  }
  try {
    const result = await deps.resolveGateway(connection).sendDirectMessage(contact.externalId, text)
    await deps.db.insert(messages).values({
      workspaceId: workspace.id,
      conversationId: conversation.id,
      externalId: result.externalId,
      direction: "outbound",
      senderType: "owner",
      text,
      sentAt: now,
    })
    await deps.db
      .update(conversations)
      .set({ ...takeOver, lastMessageAt: now, lastMessagePreview: text.slice(0, 140) })
      .where(eq(conversations.id, conversation.id))
    await withdrawDrafts(deps, workspace.id, { conversationId: conversation.id })
    await noteCapability(deps, connection, "sendMessages", "available")
    await recordActivity(deps.db, {
      workspaceId: workspace.id,
      title: `You replied to ${handle(contact.username)}`,
      status: "completed",
      kind: "dm",
      actionType: "manual_reply",
      contactUsername: contact.username,
      detail: { responseText: text, simulated, diagnostics: { instagramId: result.externalId, composioLog: result.logId } },
    })
    return { ok: true }
  } catch (error) {
    const failure = toInstagramError(error, true)
    const uncertain = failure.category === "uncertain"
    const explanation = uncertain
      ? "We couldn't confirm whether Instagram delivered this message. Check the conversation in Instagram before sending it again."
      : describeInstagramError(failure.category)
    await deps.db.insert(messages).values({
      workspaceId: workspace.id,
      conversationId: conversation.id,
      direction: "outbound",
      senderType: "owner",
      text,
      deliveryState: uncertain ? "uncertain" : "failed",
      failureReason: explanation,
      sentAt: now,
    })
    // The owner stepped in either way, so the assistant stays out of this conversation.
    await deps.db.update(conversations).set(takeOver).where(eq(conversations.id, conversation.id))
    if (failure.category === "missing_permission") await noteCapability(deps, connection, "sendMessages", "missing")
    log.warn("inbox.manual_reply_failed", { workspaceId: workspace.id, category: failure.category, composioLogId: failure.logId })
    return fail(explanation)
  }
}

async function sendPublicReply(
  deps: EngineDeps,
  workspace: WorkspaceRow,
  comment: CommentRow,
  text: string
): Promise<OperationResult> {
  const problem = textProblem("public_comment_reply", text)
  if (problem) return fail(problem)
  const connection = await activeConnection(deps, comment.connectionId)
  if (!connection) return fail("Your Instagram connection needs attention before you can reply.")
  const now = deps.now()
  const parentExternalId = comment.parentExternalId ?? comment.externalId
  try {
    const result = await deps.resolveGateway(connection).replyToComment(parentExternalId, text)
    await deps.db
      .insert(comments)
      .values({
        workspaceId: workspace.id,
        connectionId: connection.id,
        mediaId: comment.mediaId,
        externalId: result.externalId,
        parentExternalId,
        authorUsername: connection.username,
        authorExternalId: connection.igAccountId,
        text,
        isOwn: true,
        senderType: "owner",
        publishedAt: now,
      })
      .onConflictDoNothing()
    await deps.db
      .update(comments)
      .set({ handledBy: "human", unread: false, needsAttention: false, attentionReason: null, lastActivityAt: now })
      .where(eq(comments.id, comment.id))
    await withdrawDrafts(deps, workspace.id, { commentId: comment.id })
    await noteCapability(deps, connection, "replyToComments", "available")
    await recordActivity(deps.db, {
      workspaceId: workspace.id,
      title: `You replied to a comment from ${handle(comment.authorUsername)}`,
      status: "completed",
      kind: "comment",
      actionType: "manual_reply",
      contactUsername: comment.authorUsername,
      detail: {
        originalText: comment.text,
        responseText: text,
        simulated: connection.provider === "demo",
        diagnostics: { instagramId: result.externalId, composioLog: result.logId },
      },
    })
    return { ok: true }
  } catch (error) {
    const failure = toInstagramError(error, true)
    if (failure.category === "missing_permission") await noteCapability(deps, connection, "replyToComments", "missing")
    log.warn("inbox.manual_reply_failed", { workspaceId: workspace.id, category: failure.category, composioLogId: failure.logId })
    return fail(
      failure.category === "uncertain"
        ? "We couldn't confirm whether Instagram published this reply. Check the post in Instagram before sending it again."
        : describeInstagramError(failure.category)
    )
  }
}

async function sendPrivateReply(
  deps: EngineDeps,
  workspace: WorkspaceRow,
  comment: CommentRow,
  text: string
): Promise<OperationResult> {
  const problem = textProblem("private_comment_reply", text)
  if (problem) return fail(problem)
  const connection = await activeConnection(deps, comment.connectionId)
  if (!connection) return fail("Your Instagram connection needs attention before you can reply.")
  const now = deps.now()
  const eligibility = privateReplyEligibility(comment, now)
  if (eligibility.blockedBy) return fail(describePrivateReplyBlock(eligibility.blockedBy))

  // Same atomic claim the automation engine uses: only one private reply can ever be attempted.
  const claimed = await deps.db
    .update(comments)
    .set({ privateReplyStatus: "claimed" })
    .where(and(eq(comments.id, comment.id), eq(comments.privateReplyStatus, "none")))
    .returning({ id: comments.id })
  if (claimed.length === 0) return fail(describePrivateReplyBlock("already_attempted"))

  try {
    const result = await deps.resolveGateway(connection).sendPrivateCommentReply(comment.externalId, text)
    await deps.db
      .update(comments)
      .set({
        privateReplyStatus: "sent",
        privateReplyAt: now,
        handledBy: "human",
        unread: false,
        needsAttention: false,
        attentionReason: null,
        lastActivityAt: now,
      })
      .where(eq(comments.id, comment.id))
    await withdrawDrafts(deps, workspace.id, { commentId: comment.id })
    await noteCapability(deps, connection, "privateReplies", "available")
    await recordActivity(deps.db, {
      workspaceId: workspace.id,
      title: `You sent a private reply to ${handle(comment.authorUsername)}`,
      status: "completed",
      kind: "comment",
      actionType: "manual_reply",
      contactUsername: comment.authorUsername,
      detail: {
        originalText: comment.text,
        responseText: text,
        simulated: connection.provider === "demo",
        diagnostics: { instagramId: result.externalId, composioLog: result.logId },
      },
    })
    return { ok: true }
  } catch (error) {
    const failure = toInstagramError(error, true)
    const uncertain = failure.category === "uncertain"
    await deps.db
      .update(comments)
      .set({ privateReplyStatus: uncertain ? "uncertain" : "failed" })
      .where(eq(comments.id, comment.id))
    if (failure.category === "missing_permission") await noteCapability(deps, connection, "privateReplies", "missing")
    log.warn("inbox.manual_reply_failed", { workspaceId: workspace.id, category: failure.category, composioLogId: failure.logId })
    return fail(
      uncertain
        ? "We couldn't confirm whether Instagram delivered this private reply. Instagram allows only one per comment, so it won't be sent again."
        : describeInstagramError(failure.category)
    )
  }
}

export type ThreadCommand = "take_over" | "resume_ai" | "resolve" | "mark_read"

/** Owner controls over who handles a thread. The engine reads these states before every reply. */
export async function updateThread(
  deps: EngineDeps,
  workspace: WorkspaceRow,
  threadKey: string,
  command: ThreadCommand
): Promise<OperationResult> {
  const parsed = parseThreadKey(threadKey)
  if (!parsed) return fail("This conversation could not be found.")
  const { db } = deps

  if (parsed.kind === "comment") {
    const scope = and(eq(comments.id, parsed.id), eq(comments.workspaceId, workspace.id))
    if (command === "mark_read") {
      await db.update(comments).set({ unread: false }).where(scope)
      return { ok: true }
    }
    if (command !== "resolve") return fail("That isn't available for comments.")
    const rows = await db
      .update(comments)
      .set({ needsAttention: false, attentionReason: null, unread: false, handledBy: "human" })
      .where(scope)
      .returning({ id: comments.id })
    if (rows.length === 0) return fail("This comment could not be found.")
    await withdrawDrafts(deps, workspace.id, { commentId: parsed.id })
    return { ok: true }
  }

  const scope = and(eq(conversations.id, parsed.id), eq(conversations.workspaceId, workspace.id))
  const [conversation] = await db
    .select({ conversation: conversations, username: contacts.username })
    .from(conversations)
    .leftJoin(contacts, eq(conversations.contactId, contacts.id))
    .where(scope)
  if (!conversation) return fail("This conversation could not be found.")
  const who = handle(conversation.username)

  if (command === "mark_read") {
    await db.update(conversations).set({ unread: false }).where(scope)
    return { ok: true }
  }
  if (command === "take_over") {
    await db
      .update(conversations)
      .set({ status: "human_takeover", statusReason: "owner", handledBy: "human", unread: false })
      .where(scope)
    await recordActivity(db, {
      workspaceId: workspace.id,
      title: `You took over the conversation with ${who}`,
      status: "info",
      kind: "dm",
      contactUsername: conversation.username,
      detail: {},
    })
    return { ok: true }
  }
  if (command === "resume_ai") {
    await db.update(conversations).set({ status: "ai_active", statusReason: null }).where(scope)
    await recordActivity(db, {
      workspaceId: workspace.id,
      title: `The assistant is handling the conversation with ${who} again`,
      status: "info",
      kind: "dm",
      contactUsername: conversation.username,
      detail: {},
    })
    return { ok: true }
  }
  await db.update(conversations).set({ status: "resolved", statusReason: null, unread: false }).where(scope)
  await withdrawDrafts(deps, workspace.id, { conversationId: parsed.id })
  return { ok: true }
}

/** Marks every thread the workspace owns as read. */
export async function markAllRead(deps: EngineDeps, workspaceId: string): Promise<void> {
  await deps.db.update(conversations).set({ unread: false }).where(eq(conversations.workspaceId, workspaceId))
  const unread = await deps.db
    .select({ id: comments.id })
    .from(comments)
    .where(and(eq(comments.workspaceId, workspaceId), eq(comments.unread, true)))
  if (unread.length > 0) {
    await deps.db.update(comments).set({ unread: false }).where(inArray(comments.id, unread.map((row) => row.id)))
  }
}
