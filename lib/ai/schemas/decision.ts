import { z } from "zod"

export const interactionCategories = [
  "resource_request",
  "question",
  "compliment",
  "complaint",
  "refund_request",
  "human_request",
  "sensitive",
  "legal",
  "opt_out",
  "suspicious",
  "other",
] as const
export type InteractionCategory = (typeof interactionCategories)[number]

/** Categories that always go to the owner, whatever the automation or the model proposes. */
export const ESCALATION_CATEGORIES: ReadonlySet<InteractionCategory> = new Set([
  "complaint",
  "refund_request",
  "human_request",
  "sensitive",
  "legal",
])

export const proposedActionSchema = z.object({
  type: z.enum(["public_comment_reply", "private_comment_reply", "dm_reply"]),
  /** Reply text without any links. Approved links are added by the application. */
  text: z.string(),
  /** Id of an approved resource to share, or null. */
  resourceId: z.string().nullable(),
})
export type ProposedAction = z.infer<typeof proposedActionSchema>

/**
 * What the model returns for one comment or DM. It carries no recipients, account ids or URLs:
 * those are bound by the application. Length limits are applied in code rather than in the schema
 * because structured outputs do not enforce them.
 */
export const decisionSchema = z.object({
  /** Short snake_case label, e.g. "template_request" or "shipping_question". */
  intent: z.string(),
  category: z.enum(interactionCategories),
  /** Id of the automation that applies, taken from the candidates provided, or null. */
  matchedAutomationId: z.string().nullable(),
  outcome: z.enum(["execute", "review", "escalate", "ignore"]),
  actions: z.array(proposedActionSchema),
  /** One short sentence for the activity log. Not a reasoning trace. */
  summary: z.string(),
})
export type Decision = z.infer<typeof decisionSchema>

export const replySuggestionSchema = z.object({
  text: z.string(),
  resourceId: z.string().nullable(),
  /** True when the business information provided does not cover the question. */
  needsOwner: z.boolean(),
})
export type ReplySuggestion = z.infer<typeof replySuggestionSchema>

export function clampDecision(decision: Decision): Decision {
  return {
    ...decision,
    intent: decision.intent.trim().slice(0, 80) || "unknown",
    summary: decision.summary.trim().slice(0, 240),
    actions: decision.actions.slice(0, 3).map((action) => ({
      ...action,
      text: action.text.trim().slice(0, 1200),
    })),
  }
}
