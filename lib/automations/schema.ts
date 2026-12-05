import { z } from "zod"

export const triggerTypes = ["comment", "dm"] as const
export const triggerTypeSchema = z.enum(triggerTypes)
export type TriggerType = z.infer<typeof triggerTypeSchema>

export const executionModes = ["review", "auto"] as const
export const executionModeSchema = z.enum(executionModes)
export type ExecutionMode = z.infer<typeof executionModeSchema>

export const actionTypes = [
  "public_comment_reply",
  "private_comment_reply",
  "dm_reply",
  "handoff",
] as const
export const actionTypeSchema = z.enum(actionTypes)
export type ActionType = z.infer<typeof actionTypeSchema>

const instructions = z.string().trim().max(600)

const privateCommentReplyAction = z.object({
  type: z.literal("private_comment_reply"),
  instructions,
  /** Approved resource whose link is delivered. The server inserts the URL; the model never writes it. */
  resourceId: z.string().nullable(),
})

const publicCommentReplyAction = z.object({
  type: z.literal("public_comment_reply"),
  instructions,
  /** When true the reply confirms a delivery, so it is only published after the private reply succeeded. */
  requiresPrivateReply: z.boolean(),
  /** Truthful reply to publish instead when the private reply could not be sent. Null publishes nothing. */
  fallbackIfPrivateReplyFails: z.string().trim().max(300).nullable(),
})

const dmReplyAction = z.object({
  type: z.literal("dm_reply"),
  instructions,
})

const handoffAction = z.object({
  type: z.literal("handoff"),
  note: z.string().trim().max(300),
})

export const automationActionSchema = z.discriminatedUnion("type", [
  privateCommentReplyAction,
  publicCommentReplyAction,
  dmReplyAction,
  handoffAction,
])
export type AutomationAction = z.infer<typeof automationActionSchema>

export const mediaScopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({ type: z.literal("selected"), mediaIds: z.array(z.string()).min(1).max(50) }),
])
export type MediaScope = z.infer<typeof mediaScopeSchema>

export const keywordRuleSchema = z.object({
  terms: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  /** `exact`: the whole message equals a term. `contains`: a term appears as a word or phrase. */
  match: z.enum(["exact", "contains"]),
})
export type KeywordRule = z.infer<typeof keywordRuleSchema>

const COMMENT_ACTIONS: ReadonlySet<ActionType> = new Set([
  "public_comment_reply",
  "private_comment_reply",
  "handoff",
])
const DM_ACTIONS: ReadonlySet<ActionType> = new Set(["dm_reply", "handoff"])

/**
 * Declarative description of an automation. The engine interprets this; nothing here is code.
 * Name, mode, priority and status live on the automation row.
 */
export const automationDefinitionSchema = z
  .object({
    trigger: triggerTypeSchema,
    mediaScope: mediaScopeSchema,
    /** Hard requirement when set: the message must match before Claude is asked anything. */
    keywords: keywordRuleSchema.nullable(),
    /** Plain-language description of who this automation is for. */
    intent: z.string().trim().min(1).max(500),
    /** Plain-language description of who it must not respond to. */
    exclude: z.string().trim().max(500).nullable(),
    actions: z.array(automationActionSchema).min(1).max(3),
    /** Approved resources this automation may share. */
    resourceIds: z.array(z.string()).max(10),
    /** Whether replies may draw on the business profile and FAQs. */
    useKnowledge: z.boolean(),
    replyInstructions: z.string().trim().max(1000),
    whenUnsure: z.enum(["review", "ignore"]),
  })
  .superRefine((definition, ctx) => {
    const allowed = definition.trigger === "comment" ? COMMENT_ACTIONS : DM_ACTIONS
    const seen = new Set<ActionType>()
    for (const [index, action] of definition.actions.entries()) {
      if (!allowed.has(action.type)) {
        ctx.addIssue({
          code: "custom",
          path: ["actions", index, "type"],
          message: `A ${definition.trigger} automation cannot use the ${action.type} action.`,
        })
      }
      if (seen.has(action.type)) {
        ctx.addIssue({
          code: "custom",
          path: ["actions", index, "type"],
          message: "Each action can only be used once per automation.",
        })
      }
      seen.add(action.type)
      if (
        action.type === "private_comment_reply" &&
        action.resourceId &&
        !definition.resourceIds.includes(action.resourceId)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["actions", index, "resourceId"],
          message: "The delivered resource must be one of the automation's approved resources.",
        })
      }
      if (
        action.type === "public_comment_reply" &&
        action.requiresPrivateReply &&
        !definition.actions.some((other) => other.type === "private_comment_reply")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["actions", index, "requiresPrivateReply"],
          message: "A confirmation reply needs a private reply action to confirm.",
        })
      }
    }
    if (definition.trigger === "dm" && definition.mediaScope.type !== "all") {
      ctx.addIssue({
        code: "custom",
        path: ["mediaScope"],
        message: "DM automations are not tied to a post.",
      })
    }
  })

export type AutomationDefinition = z.infer<typeof automationDefinitionSchema>

export function isHandoffAutomation(definition: AutomationDefinition): boolean {
  return definition.actions.every((action) => action.type === "handoff")
}

export function definitionSendsPrivateReplies(definition: AutomationDefinition): boolean {
  return definition.actions.some((action) => action.type === "private_comment_reply")
}

/** Something the owner still has to supply before an automation can be activated. */
export interface MissingRequirement {
  kind: "resource" | "media"
  /** Stable key so the UI can match an answer to the requirement. */
  key: string
  label: string
  question: string
}
