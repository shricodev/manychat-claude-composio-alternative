"use server"

import { and, eq, isNull } from "drizzle-orm"
import { refresh } from "next/cache"
import { z } from "zod"
import { aiUsage, automations, faqs, resources } from "@/db/schema"
import { resolveAiEngine } from "@/lib/ai"
import type { AiEngineKind } from "@/lib/ai/types"
import { stripUnapprovedLinks } from "@/lib/automations/links"
import { requireWorkspace } from "@/lib/auth/workspace"
import { loadKnowledge, saveBrandVoice, saveBusinessProfile } from "@/lib/knowledge/queries"
import { aiFailure, done, failed, ok, type ActionResult } from "./result"

const line = (max: number) => z.string().trim().max(max)

const profileInput = z.object({
  name: line(120),
  description: line(1000),
  website: line(300),
  contact: line(300),
  hours: line(300),
  offerings: line(2000),
  policies: line(2000),
})

export async function saveProfile(input: unknown): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  const parsed = profileInput.partial().safeParse(input)
  if (!parsed.success) return failed("Some of that is too long to save. Shorten it and try again.")
  await saveBusinessProfile(db, workspace.id, parsed.data)
  refresh()
  return done
}

const voiceInput = z.object({
  tone: z.enum(["friendly", "casual", "professional", "enthusiastic", "minimal"]),
  customInstructions: line(1000),
  exampleReplies: z.array(line(300)).max(5),
  emojiUsage: z.enum(["none", "sparingly", "often"]),
  responseLength: z.enum(["short", "medium", "detailed"]),
  language: line(40),
  addressByName: z.boolean(),
})

export async function saveVoice(input: unknown): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  const parsed = voiceInput.partial().safeParse(input)
  if (!parsed.success) return failed("Those voice settings aren't valid.")
  const values = parsed.data
  if (values.exampleReplies) values.exampleReplies = values.exampleReplies.filter((reply) => reply.length > 0)
  await saveBrandVoice(db, workspace.id, values)
  refresh()
  return done
}

const previewInput = z.object({
  voice: voiceInput,
  question: z.string().trim().min(1, "Type a sample question.").max(500),
})

/** Shows how a reply would sound with voice settings that have not been saved yet. */
export async function previewVoice(input: unknown): Promise<ActionResult<{ text: string; engine: AiEngineKind }>> {
  const { db, workspace } = await requireWorkspace()
  const parsed = previewInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const knowledge = await loadKnowledge(db, workspace.id)
  try {
    const result = await resolveAiEngine(workspace.mode).suggestReply({
      kind: "dm",
      text: parsed.data.question,
      authorUsername: "sample_customer",
      post: null,
      thread: [],
      business: knowledge.profile,
      faqs: knowledge.faqs.slice(0, 12),
      resources: [],
      voice: { ...knowledge.voice, ...parsed.data.voice },
      ownerHint: null,
    })
    if (result.usage) {
      await db.insert(aiUsage).values({
        workspaceId: workspace.id,
        purpose: "voice_preview",
        model: result.usage.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      })
    }
    return ok({ text: stripUnapprovedLinks(result.value.text, []).text.trim(), engine: result.engine })
  } catch (error) {
    return aiFailure(error, workspace.id)
  }
}

const faqInput = z.object({
  id: z.uuid().nullable(),
  question: z.string().trim().min(1, "Add the question.").max(300),
  answer: z.string().trim().min(1, "Add the answer.").max(1500),
})

export async function saveFaq(input: unknown): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  const parsed = faqInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const { id, question, answer } = parsed.data
  if (id) {
    const rows = await db
      .update(faqs)
      .set({ question, answer })
      .where(and(eq(faqs.id, id), eq(faqs.workspaceId, workspace.id)))
      .returning({ id: faqs.id })
    if (rows.length === 0) return failed("That question no longer exists.")
  } else {
    await db.insert(faqs).values({ workspaceId: workspace.id, question, answer })
  }
  refresh()
  return done
}

export async function deleteFaq(id: string): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (!z.uuid().safeParse(id).success) return failed("That question no longer exists.")
  await db.delete(faqs).where(and(eq(faqs.id, id), eq(faqs.workspaceId, workspace.id)))
  refresh()
  return done
}

const resourceInput = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, "Give the link a name.").max(80),
  url: z
    .url("Enter a full link, starting with https://")
    .max(500)
    .refine((value) => /^https?:\/\//i.test(value), "Enter a full link, starting with https://"),
  description: line(300),
})

export async function saveResource(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { db, workspace } = await requireWorkspace()
  const parsed = resourceInput.safeParse(input)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const { id, ...values } = parsed.data
  if (id) {
    const rows = await db
      .update(resources)
      .set(values)
      .where(and(eq(resources.id, id), eq(resources.workspaceId, workspace.id)))
      .returning({ id: resources.id })
    if (rows.length === 0) return failed("That link no longer exists.")
    refresh()
    return ok({ id })
  }
  const [row] = await db.insert(resources).values({ workspaceId: workspace.id, ...values }).returning({ id: resources.id })
  refresh()
  return ok({ id: row.id })
}

export async function deleteResource(id: string): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (!z.uuid().safeParse(id).success) return failed("That link no longer exists.")
  const inUse = (
    await db
      .select({ name: automations.name, definition: automations.definition })
      .from(automations)
      .where(and(eq(automations.workspaceId, workspace.id), isNull(automations.deletedAt)))
  ).filter((automation) => automation.definition.resourceIds.includes(id))
  if (inUse.length > 0) {
    return failed(
      `This link is used by ${inUse.map((automation) => `"${automation.name}"`).join(", ")}. Remove it there first.`
    )
  }
  await db.delete(resources).where(and(eq(resources.id, id), eq(resources.workspaceId, workspace.id)))
  refresh()
  return done
}
