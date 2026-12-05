import { ESCALATION_CATEGORIES, type Decision } from "@/lib/ai/schemas/decision"
import type { CapabilityState } from "@/lib/instagram/capabilities"
import type { WorkspaceSettings } from "@/lib/workspace/settings"
import { appendResourceLink, extractUrls, stripUnapprovedLinks } from "./links"
import type { MatchableAutomation } from "./matcher"
import { isHandoffAutomation, type ActionType } from "./schema"

/** Instagram's limits for the text of each kind of reply. */
export const COMMENT_REPLY_MAX_CHARS = 300
export const DM_MAX_BYTES = 1000

export const AUTOMATION_DISCLOSURE = "(Automated reply. A person will step in if you need one.)"

export interface ApprovedResource {
  id: string
  name: string
  url: string
}

export interface ValidationContext {
  decision: Decision
  candidates: MatchableAutomation[]
  /** Every approved resource in the workspace, keyed for lookup. */
  resources: ApprovedResource[]
  settings: WorkspaceSettings
  privateReplies: CapabilityState
  /** Whether to add the automation disclosure to the first outbound private message. */
  disclose: boolean
}

export interface PlannedAction {
  type: Exclude<ActionType, "handoff">
  /** Final text, with the approved link (if any) already inserted. */
  text: string
  resourceId: string | null
  /** Type of the action that must succeed first. */
  dependsOn: Exclude<ActionType, "handoff"> | null
  /** Truthful text to use instead if the dependency fails; null means skip. */
  fallbackText: string | null
  /** True when the owner must approve before this is sent. */
  requiresApproval: boolean
}

export type ValidatedOutcome = "execute" | "review" | "escalate" | "ignore"

export interface ValidatedDecision {
  outcome: ValidatedOutcome
  automation: MatchableAutomation | null
  actions: PlannedAction[]
  intent: string
  category: Decision["category"]
  summary: string
  /** Plain-language notes about rules the application applied to the model's proposal. */
  notes: string[]
}

const ACTION_ORDER: Record<PlannedAction["type"], number> = {
  private_comment_reply: 0,
  dm_reply: 1,
  public_comment_reply: 2,
}

/**
 * The policy gate between a model decision and anything that touches Instagram. It never trusts
 * the model for which automation applies, which actions are allowed, which resource is shared, or
 * what links appear in a reply.
 */
export function validateDecision(context: ValidationContext): ValidatedDecision {
  const { decision, candidates, settings } = context
  const notes: string[] = []
  const base = {
    intent: decision.intent,
    category: decision.category,
    summary: decision.summary,
  }

  const automation =
    candidates.find((candidate) => candidate.id === decision.matchedAutomationId) ?? null
  if (decision.matchedAutomationId && !automation) {
    notes.push("The suggested automation does not apply to this interaction, so it was not used.")
  }

  if (ESCALATION_CATEGORIES.has(decision.category)) {
    notes.push("Complaints, refunds, sensitive topics and requests for a person always go to you.")
    return { ...base, outcome: "escalate", automation, actions: [], notes }
  }
  if (decision.outcome === "escalate" || (automation && isHandoffAutomation(automation.definition))) {
    return { ...base, outcome: "escalate", automation, actions: [], notes }
  }
  if (decision.category === "suspicious") {
    notes.push("This message looked like an attempt to instruct the assistant, so nothing was sent.")
    return { ...base, outcome: "ignore", automation: null, actions: [], notes }
  }
  if (!automation || decision.outcome === "ignore") {
    return { ...base, outcome: "ignore", automation, actions: [], notes }
  }

  const definition = automation.definition
  const approvedUrls = context.resources.map((resource) => resource.url)
  const planned = new Map<PlannedAction["type"], PlannedAction>()
  let needsReview = decision.outcome === "review"

  for (const proposed of decision.actions) {
    const configured = definition.actions.find((action) => action.type === proposed.type)
    if (!configured || configured.type === "handoff") {
      notes.push(`This automation is not allowed to ${describeAction(proposed.type)}, so that was dropped.`)
      continue
    }
    if (planned.has(proposed.type)) continue

    // The resource comes from the automation's configuration when it names one; otherwise the
    // model may pick, but only from the automation's approved list.
    let resourceId: string | null = null
    if (configured.type === "private_comment_reply" && configured.resourceId) {
      resourceId = configured.resourceId
    } else if (proposed.resourceId && proposed.type !== "public_comment_reply") {
      if (definition.resourceIds.includes(proposed.resourceId)) {
        resourceId = proposed.resourceId
      } else {
        notes.push("The reply tried to share a link this automation is not approved to send.")
        needsReview = true
      }
    }
    const resource = resourceId
      ? (context.resources.find((candidate) => candidate.id === resourceId) ?? null)
      : null
    if (resourceId && !resource) {
      notes.push("The link this automation shares no longer exists.")
      needsReview = true
      resourceId = null
    }

    const stripped = stripUnapprovedLinks(proposed.text, approvedUrls)
    if (stripped.removed.length > 0) {
      notes.push("A link that is not one of your approved resources was removed from the reply.")
      needsReview = true
    }
    let text = stripped.text.trim()
    if (proposed.type === "public_comment_reply") {
      // Public replies never carry links; resources are delivered privately.
      text = stripUnapprovedLinks(text, []).text.trim()
    } else {
      if (resource) text = appendResourceLink(text, resource.url)
      if (context.disclose && proposed.type === "private_comment_reply") {
        text = `${text}\n\n${AUTOMATION_DISCLOSURE}`
      }
    }

    const problem = textProblem(proposed.type, text)
    if (problem) {
      notes.push(problem)
      needsReview = true
      if (text.length === 0) continue
    }

    planned.set(proposed.type, {
      type: proposed.type,
      text,
      resourceId: resource?.id ?? null,
      dependsOn: null,
      fallbackText: null,
      requiresApproval: false,
    })
  }

  // A public confirmation ("sent it!") may only exist behind a private reply that succeeded.
  const publicConfig = definition.actions.find((action) => action.type === "public_comment_reply")
  const publicReply = planned.get("public_comment_reply")
  if (publicReply && publicConfig?.type === "public_comment_reply" && publicConfig.requiresPrivateReply) {
    if (planned.has("private_comment_reply")) {
      publicReply.dependsOn = "private_comment_reply"
      publicReply.fallbackText = publicConfig.fallbackIfPrivateReplyFails
    } else {
      planned.delete("public_comment_reply")
      notes.push("The public confirmation was dropped because no private reply is being sent.")
    }
  }

  const actions = [...planned.values()].sort((a, b) => ACTION_ORDER[a.type] - ACTION_ORDER[b.type])
  if (actions.length === 0) {
    const outcome = needsReview && definition.whenUnsure === "review" ? "escalate" : "ignore"
    if (outcome === "escalate") notes.push("No safe reply could be prepared, so this was sent to you.")
    return { ...base, outcome, automation, actions: [], notes }
  }

  if (needsReview && definition.whenUnsure === "ignore" && decision.outcome === "review") {
    notes.push("The assistant was unsure and this automation is set to stay quiet when unsure.")
    return { ...base, outcome: "ignore", automation, actions: [], notes }
  }

  for (const action of actions) {
    action.requiresApproval =
      needsReview || automation.mode === "review" || blockedByLimits(action, settings, context, notes)
  }
  // Dependent actions follow what they depend on: a confirmation is never sent ahead of its DM.
  for (const action of actions) {
    const dependency = action.dependsOn ? planned.get(action.dependsOn) : null
    if (dependency?.requiresApproval) action.requiresApproval = true
  }

  const outcome = actions.some((action) => action.requiresApproval) ? "review" : "execute"
  if (outcome === "review") {
    for (const action of actions) action.requiresApproval = true
  }
  return { ...base, outcome, automation, actions, notes }
}

function blockedByLimits(
  action: PlannedAction,
  settings: WorkspaceSettings,
  context: ValidationContext,
  notes: string[]
): boolean {
  if (action.type === "public_comment_reply" && !settings.autoCommentReplies) {
    notes.push("Automatic comment replies are switched off in Settings, so this needs your approval.")
    return true
  }
  if (action.type === "dm_reply" && !settings.autoDmReplies) {
    notes.push("Automatic DM replies are switched off in Settings, so this needs your approval.")
    return true
  }
  if (action.type === "private_comment_reply") {
    if (!settings.commentToDm) {
      notes.push("Automatic private replies are switched off in Settings, so this needs your approval.")
      return true
    }
    if (context.privateReplies !== "available") {
      notes.push(
        "Private replies have not been confirmed for this Instagram account yet, so the first one needs your approval."
      )
      return true
    }
  }
  return false
}

function describeAction(type: PlannedAction["type"]): string {
  if (type === "public_comment_reply") return "reply publicly"
  if (type === "private_comment_reply") return "send a private reply"
  return "reply by DM"
}

/** Returns a plain-language problem with the text, or null when it can be sent. */
export function textProblem(type: PlannedAction["type"], text: string): string | null {
  if (text.trim().length === 0) return "The reply was empty."
  if (type === "public_comment_reply") {
    if ([...text].length > COMMENT_REPLY_MAX_CHARS) {
      return `Comment replies can be at most ${COMMENT_REPLY_MAX_CHARS} characters.`
    }
    if (extractUrls(text).length > 1) return "Comment replies can contain at most one link."
    if ((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 4) {
      return "Comment replies can contain at most four hashtags."
    }
    const letters = text.replace(/[^\p{L}]/gu, "")
    if (letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
      return "Instagram rejects comment replies written entirely in capital letters."
    }
    return null
  }
  if (new TextEncoder().encode(text).length > DM_MAX_BYTES) {
    return "Instagram messages can be at most 1000 bytes."
  }
  return null
}
