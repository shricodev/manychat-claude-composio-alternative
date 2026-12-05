import { z } from "zod"

/**
 * What the model returns when the owner describes an automation. It is deliberately flat and
 * symbolic: posts are named by role ("latest_reel"), links by the id of an approved resource. The
 * application resolves both and builds the real definition, so the model cannot invent either.
 */
export const automationDraftSchema = z.object({
  /** False when the instruction is not something this product can automate. */
  understood: z.boolean(),
  /** When not understood: one friendly sentence saying what is missing or unsupported. */
  clarification: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  trigger: z.enum(["comment", "dm"]),
  mediaTarget: z.enum(["all_posts", "latest_reel", "latest_post", "selected_post"]),
  /** Only when the owner asked for a specific word or phrase. Empty otherwise. */
  keywords: z.array(z.string()),
  keywordMatch: z.enum(["exact", "contains"]),
  intent: z.string(),
  exclude: z.string().nullable(),
  privateReply: z
    .object({
      instructions: z.string(),
      /** Id of the approved resource to deliver, or null. */
      resourceId: z.string().nullable(),
    })
    .nullable(),
  publicReply: z
    .object({
      instructions: z.string(),
      /** True when the reply tells the person something was sent to them privately. */
      confirmsPrivateReply: z.boolean(),
      fallbackIfPrivateReplyFails: z.string().nullable(),
    })
    .nullable(),
  dmReply: z.object({ instructions: z.string() }).nullable(),
  handoff: z.object({ note: z.string() }).nullable(),
  /** Ids of approved resources replies may share. */
  resourceIds: z.array(z.string()),
  /** Links the owner referred to that are not among the approved resources. */
  missingResources: z.array(z.object({ label: z.string(), question: z.string() })),
  useKnowledge: z.boolean(),
  replyInstructions: z.string(),
  whenUnsure: z.enum(["review", "ignore"]),
})

export type AutomationDraft = z.infer<typeof automationDraftSchema>
