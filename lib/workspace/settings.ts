import { z } from "zod"
import { executionModeSchema } from "@/lib/automations/schema"

export const workspaceSettingsSchema = z.object({
  defaultMode: executionModeSchema.default("review"),
  autoCommentReplies: z.boolean().default(true),
  commentToDm: z.boolean().default(true),
  autoDmReplies: z.boolean().default(true),
  /** Ceiling on automated outbound actions per rolling hour, on top of Instagram's own limits. */
  maxAutoRepliesPerHour: z.number().int().min(1).max(500).default(60),
  /** Send unanswerable questions to the owner instead of asking the customer to clarify. */
  escalateUnknownQuestions: z.boolean().default(true),
  /** Add a short note to the first automated DM that an assistant may be replying. */
  discloseAutomation: z.boolean().default(true),
})

export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>

export const defaultWorkspaceSettings: WorkspaceSettings = workspaceSettingsSchema.parse({})

export function parseWorkspaceSettings(value: unknown): WorkspaceSettings {
  const parsed = workspaceSettingsSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : defaultWorkspaceSettings
}
