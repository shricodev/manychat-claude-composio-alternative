"use server"

import { and, desc, eq } from "drizzle-orm"
import { refresh } from "next/cache"
import { z } from "zod"
import { aiUsage, media } from "@/db/schema"
import { resolveAiEngine } from "@/lib/ai"
import type { AiEngineKind } from "@/lib/ai/types"
import { draftToAutomation, type BuiltAutomation } from "@/lib/automations/builder"
import { postContextFor } from "@/lib/automations/context"
import { testAutomation, type SandboxResult } from "@/lib/automations/sandbox"
import { automationDefinitionSchema, executionModeSchema } from "@/lib/automations/schema"
import {
  activateAutomation,
  createAutomation,
  deleteAutomation,
  pauseAutomation,
  setAutomationMode,
  updateAutomation,
} from "@/lib/automations/service"
import { requireWorkspace } from "@/lib/auth/workspace"
import { parseCapabilities } from "@/lib/instagram/capabilities"
import { getWorkspaceConnection } from "@/lib/instagram/connection-service"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { aiFailure, done, failed, ok, type ActionResult } from "./result"

export interface DescribedAutomation extends BuiltAutomation {
  engine: AiEngineKind
}

const describeInput = z.object({
  instruction: z.string().trim().min(8, "Describe what you'd like to automate in a sentence or two.").max(1200),
  selectedMediaId: z.uuid().nullable(),
})

/** Turns a plain-language instruction into a draft automation for the owner to review. Saves nothing. */
export async function describeAutomation(input: unknown): Promise<ActionResult<DescribedAutomation>> {
  const { db, workspace } = await requireWorkspace()
  const parsed = describeInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const { instruction } = parsed.data

  const knowledge = await loadKnowledge(db, workspace.id)
  const recent = await db
    .select({ id: media.id, productType: media.mediaProductType })
    .from(media)
    .where(eq(media.workspaceId, workspace.id))
    .orderBy(desc(media.publishedAt))
    .limit(30)
  let selectedMediaId: string | null = null
  if (parsed.data.selectedMediaId) {
    const [owned] = await db
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.id, parsed.data.selectedMediaId), eq(media.workspaceId, workspace.id)))
    selectedMediaId = owned?.id ?? null
  }

  try {
    const result = await resolveAiEngine(workspace.mode).buildAutomation({
      instruction,
      resources: knowledge.resources.map(({ id, name, description }) => ({ id, name, description })),
      business: knowledge.profile,
      hasSelectedPost: selectedMediaId !== null,
    })
    if (result.usage) {
      await db.insert(aiUsage).values({
        workspaceId: workspace.id,
        purpose: "build_automation",
        model: result.usage.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      })
    }
    const built = draftToAutomation(result.value, {
      resourceIds: knowledge.resources.map((resource) => resource.id),
      selectedMediaId,
      latestReelId: recent.find((post) => post.productType === "REELS")?.id ?? null,
      latestPostId: recent[0]?.id ?? null,
    })
    return ok({ ...built, engine: result.engine })
  } catch (error) {
    return aiFailure(error, workspace.id)
  }
}

const saveInput = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, "Give the automation a name.").max(80),
  description: z.string().trim().max(300),
  instruction: z.string().trim().max(1200).nullable(),
  templateKey: z.string().max(60).nullable(),
  definition: automationDefinitionSchema,
  mode: executionModeSchema,
  priority: z.number().int().min(0).max(10).optional(),
})

export async function saveAutomation(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { db, workspace } = await requireWorkspace()
  const parsed = saveInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const { id, ...values } = parsed.data
  const result = id
    ? await updateAutomation(db, workspace.id, id, values)
    : await createAutomation(db, workspace.id, values)
  if (!result.ok) return failed(result.error)
  refresh()
  return ok({ id: result.value.id })
}

export async function setAutomationActive(id: string, active: boolean): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (!z.uuid().safeParse(id).success) return failed("This automation no longer exists.")
  const result = active
    ? await activateAutomation(db, workspace, await getWorkspaceConnection(db, workspace.id), id)
    : await pauseAutomation(db, workspace.id, id)
  if (!result.ok) return failed(result.error)
  refresh()
  return done
}

export async function changeAutomationMode(id: string, mode: unknown): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  const parsedMode = executionModeSchema.safeParse(mode)
  if (!z.uuid().safeParse(id).success || !parsedMode.success) return failed("That change isn't valid.")
  const result = await setAutomationMode(db, workspace.id, id, parsedMode.data)
  if (!result.ok) return failed(result.error)
  refresh()
  return done
}

export async function removeAutomation(id: string): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (!z.uuid().safeParse(id).success || !(await deleteAutomation(db, workspace.id, id))) {
    return failed("This automation no longer exists.")
  }
  refresh()
  return done
}

const testInput = z.object({
  automationId: z.uuid().nullable(),
  name: z.string().trim().max(80),
  definition: automationDefinitionSchema,
  mode: executionModeSchema,
  sampleText: z.string().trim().min(1, "Type a sample message to test.").max(1000),
})

/** Runs a sample message through the automation. There is no path from here to Instagram. */
export async function runAutomationTest(input: unknown): Promise<ActionResult<SandboxResult>> {
  const { db, workspace, settings } = await requireWorkspace()
  const parsed = testInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const { definition } = parsed.data
  const knowledge = await loadKnowledge(db, workspace.id)
  const connection = await getWorkspaceConnection(db, workspace.id)

  let post = null
  if (definition.trigger === "comment" && definition.mediaScope.type === "selected") {
    const [owned] = await db
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.id, definition.mediaScope.mediaIds[0]), eq(media.workspaceId, workspace.id)))
    post = owned ? await postContextFor(db, owned.id) : null
  }

  try {
    const result = await testAutomation(resolveAiEngine(workspace.mode), {
      automation: {
        id: parsed.data.automationId,
        name: parsed.data.name || "Untitled automation",
        definition,
        mode: parsed.data.mode,
      },
      sampleText: parsed.data.sampleText,
      post,
      knowledge,
      settings,
      privateReplies: parseCapabilities(connection?.capabilities).privateReplies,
    })
    return ok(result)
  } catch (error) {
    return aiFailure(error, workspace.id)
  }
}
