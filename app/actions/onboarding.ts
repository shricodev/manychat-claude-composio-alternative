"use server"

import { z } from "zod"
import { requireWorkspace } from "@/lib/auth/workspace"
import { saveBrandVoice, saveBusinessProfile } from "@/lib/knowledge/queries"
import { done, failed, type ActionResult } from "./result"

const input = z.object({
  name: z.string().trim().max(120),
  offerings: z.string().trim().max(2000),
  website: z.string().trim().max(300),
  tone: z.enum(["friendly", "casual", "professional", "enthusiastic", "minimal"]),
})

export async function saveOnboardingBusiness(raw: unknown): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  const parsed = input.safeParse(raw)
  if (!parsed.success) return failed("Some of that is too long to save. Shorten it and try again.")
  const { tone, ...profile } = parsed.data
  await saveBusinessProfile(db, workspace.id, profile)
  await saveBrandVoice(db, workspace.id, { tone })
  return done
}
