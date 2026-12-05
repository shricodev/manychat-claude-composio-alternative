import type { AutomationDraft } from "@/lib/ai/schemas/automation-draft"
import {
  automationDefinitionSchema,
  type AutomationAction,
  type AutomationDefinition,
  type MediaScope,
  type MissingRequirement,
} from "./schema"

export interface BuilderContext {
  /** Ids of the workspace's approved resources. */
  resourceIds: string[]
  selectedMediaId: string | null
  latestReelId: string | null
  latestPostId: string | null
}

export interface BuiltAutomation {
  understood: boolean
  clarification: string | null
  name: string
  description: string
  definition: AutomationDefinition
  /** Things the owner must supply before this can be saved. */
  missing: MissingRequirement[]
}

const clip = (text: string, max: number) => text.trim().slice(0, max)

/**
 * Turns the model's draft into a definition the engine can run. Everything that names a real
 * object (a post, a link) is resolved here against the workspace, never taken from the model.
 */
export function draftToAutomation(draft: AutomationDraft, context: BuilderContext): BuiltAutomation {
  const missing: MissingRequirement[] = []
  const known = new Set(context.resourceIds)
  const trigger = draft.trigger

  let mediaScope: MediaScope = { type: "all" }
  if (trigger === "comment" && draft.mediaTarget !== "all_posts") {
    const mediaId =
      draft.mediaTarget === "selected_post"
        ? context.selectedMediaId
        : draft.mediaTarget === "latest_reel"
          ? context.latestReelId
          : context.latestPostId
    if (mediaId) {
      mediaScope = { type: "selected", mediaIds: [mediaId] }
    } else {
      missing.push({
        kind: "media",
        key: "media",
        label: draft.mediaTarget === "latest_reel" ? "Your latest reel" : "A post",
        question:
          draft.mediaTarget === "latest_reel"
            ? "We couldn't find a reel on your account yet. Choose which post this should apply to."
            : "Choose which post this should apply to.",
      })
    }
  }

  const resourceIds = [...new Set(draft.resourceIds.filter((id) => known.has(id)))]
  const actions: AutomationAction[] = []

  if (trigger === "comment" && draft.privateReply) {
    const resourceId =
      draft.privateReply.resourceId && known.has(draft.privateReply.resourceId)
        ? draft.privateReply.resourceId
        : null
    if (resourceId && !resourceIds.includes(resourceId)) resourceIds.push(resourceId)
    actions.push({
      type: "private_comment_reply",
      instructions: clip(draft.privateReply.instructions, 600),
      resourceId,
    })
  }
  if (trigger === "comment" && draft.publicReply) {
    const confirms = draft.publicReply.confirmsPrivateReply && actions.some((a) => a.type === "private_comment_reply")
    actions.push({
      type: "public_comment_reply",
      instructions: clip(draft.publicReply.instructions, 600),
      requiresPrivateReply: confirms,
      fallbackIfPrivateReplyFails:
        confirms && draft.publicReply.fallbackIfPrivateReplyFails
          ? clip(draft.publicReply.fallbackIfPrivateReplyFails, 300)
          : null,
    })
  }
  if (trigger === "dm" && draft.dmReply) {
    actions.push({ type: "dm_reply", instructions: clip(draft.dmReply.instructions, 600) })
  }
  if (draft.handoff && actions.length === 0) {
    actions.push({ type: "handoff", note: clip(draft.handoff.note, 300) })
  }

  for (const [index, entry] of draft.missingResources.slice(0, 3).entries()) {
    missing.push({
      kind: "resource",
      key: `resource:${index}`,
      label: clip(entry.label, 60) || "Link",
      question: clip(entry.question, 200) || "Which link should be shared?",
    })
  }

  const terms = [...new Set(draft.keywords.map((term) => clip(term, 60)).filter((term) => term.length > 0))].slice(0, 20)
  const candidate = {
    trigger,
    mediaScope,
    keywords: terms.length > 0 ? { terms, match: draft.keywordMatch } : null,
    intent: clip(draft.intent, 500) || "Messages this automation should respond to.",
    exclude: draft.exclude ? clip(draft.exclude, 500) || null : null,
    actions,
    resourceIds: resourceIds.slice(0, 10),
    useKnowledge: draft.useKnowledge,
    replyInstructions: clip(draft.replyInstructions, 1000),
    whenUnsure: draft.whenUnsure,
  }
  const parsed = automationDefinitionSchema.safeParse(candidate)
  const understood = draft.understood && parsed.success
  return {
    understood,
    clarification: understood
      ? null
      : draft.clarification?.trim() ||
        "That doesn't look like something we can automate yet. Try describing which comments or messages to reply to, and what to say.",
    name: clip(draft.name, 60) || "New automation",
    description: clip(draft.description, 200),
    definition: parsed.success ? parsed.data : FALLBACK_DEFINITION,
    missing,
  }
}

const FALLBACK_DEFINITION: AutomationDefinition = {
  trigger: "comment",
  mediaScope: { type: "all" },
  keywords: null,
  intent: "Messages this automation should respond to.",
  exclude: null,
  actions: [{ type: "public_comment_reply", instructions: "", requiresPrivateReply: false, fallbackIfPrivateReplyFails: null }],
  resourceIds: [],
  useKnowledge: false,
  replyInstructions: "",
  whenUnsure: "review",
}
