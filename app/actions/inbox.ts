"use server"

import { and, eq } from "drizzle-orm"
import { refresh } from "next/cache"
import { z } from "zod"
import { comments, conversations } from "@/db/schema"
import type { AiEngineKind } from "@/lib/ai/types"
import { approveExecution, regenerateExecution, rejectExecution } from "@/lib/automations/approvals"
import { requireWorkspace, type WorkspaceContext } from "@/lib/auth/workspace"
import { markAllRead, sendManualReply, updateThread } from "@/lib/inbox/operations"
import { parseThreadKey } from "@/lib/inbox/queries"
import { suggestForThread } from "@/lib/inbox/suggest"
import { createEngineDeps, createInlineEngineDeps } from "@/lib/jobs/deps"
import { aiFailure, done, failed, ok, type ActionResult } from "./result"

function depsFor(context: WorkspaceContext) {
  return context.isDemo ? createInlineEngineDeps(context.db) : createEngineDeps(context.db)
}

const replyInput = z.object({
  threadKey: z.string().max(40),
  text: z.string().trim().min(1, "Write a reply first.").max(1200),
  channel: z.enum(["dm", "public", "private"]),
})

export async function sendReply(input: unknown): Promise<ActionResult> {
  const context = await requireWorkspace()
  const parsed = replyInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const result = await sendManualReply(depsFor(context), context.workspace, parsed.data)
  refresh()
  return result.ok ? done : failed(result.error)
}

export async function runThreadCommand(threadKey: string, command: unknown): Promise<ActionResult> {
  const context = await requireWorkspace()
  const parsed = z.enum(["take_over", "resume_ai", "resolve", "mark_read"]).safeParse(command)
  if (!parsed.success) return failed("That isn't available.")
  const result = await updateThread(depsFor(context), context.workspace, threadKey, parsed.data)
  refresh()
  return result.ok ? done : failed(result.error)
}

export async function markEverythingRead(): Promise<ActionResult> {
  const context = await requireWorkspace()
  await markAllRead(depsFor(context), context.workspace.id)
  refresh()
  return done
}

const approveInput = z.object({
  executionId: z.uuid(),
  edits: z.record(z.uuid(), z.string().trim().min(1).max(1200)).optional(),
})

/** Owner approval is the only way a draft is ever sent. */
export async function approveDraft(input: unknown): Promise<ActionResult> {
  const context = await requireWorkspace()
  const parsed = approveInput.safeParse(input)
  if (!parsed.success) return failed("That draft can't be approved as written.")
  const result = await approveExecution(depsFor(context), { workspaceId: context.workspace.id, ...parsed.data })
  refresh()
  return result.ok ? done : failed(result.error)
}

export async function rejectDraft(executionId: string): Promise<ActionResult> {
  const context = await requireWorkspace()
  if (!z.uuid().safeParse(executionId).success) return failed("This draft no longer exists.")
  const result = await rejectExecution(depsFor(context), { workspaceId: context.workspace.id, executionId })
  refresh()
  return result.ok ? done : failed(result.error)
}

export async function regenerateDraft(executionId: string, hint: string | null): Promise<ActionResult> {
  const context = await requireWorkspace()
  if (!z.uuid().safeParse(executionId).success) return failed("This draft no longer exists.")
  try {
    const result = await regenerateExecution(depsFor(context), {
      workspaceId: context.workspace.id,
      executionId,
      hint: hint?.trim().slice(0, 300) || null,
    })
    refresh()
    return result.ok ? done : failed(result.error)
  } catch (error) {
    return aiFailure(error, context.workspace.id)
  }
}

/** Drafts a reply into the composer. Nothing is sent until the owner sends it. */
export async function suggestReply(
  threadKey: string,
  hint: string | null
): Promise<ActionResult<{ text: string; needsOwner: boolean; engine: AiEngineKind }>> {
  const context = await requireWorkspace()
  const { db, workspace } = context
  const parsed = parseThreadKey(threadKey)
  if (!parsed) return failed("This conversation could not be found.")
  const [comment] =
    parsed.kind === "comment"
      ? await db.select().from(comments).where(and(eq(comments.id, parsed.id), eq(comments.workspaceId, workspace.id)))
      : []
  const [conversation] =
    parsed.kind === "dm"
      ? await db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, parsed.id), eq(conversations.workspaceId, workspace.id)))
      : []
  if (!comment && !conversation) return failed("This conversation could not be found.")
  try {
    const suggestion = await suggestForThread(depsFor(context), {
      workspace,
      comment,
      conversation,
      hint: hint?.trim().slice(0, 300) || null,
    })
    if (!suggestion.text) return failed("The assistant didn't have enough to go on. Try adding a short note about what to say.")
    return ok(suggestion)
  } catch (error) {
    return aiFailure(error, workspace.id)
  }
}
