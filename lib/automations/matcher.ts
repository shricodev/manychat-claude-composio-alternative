import {
  isHandoffAutomation,
  type AutomationDefinition,
  type ExecutionMode,
  type KeywordRule,
  type TriggerType,
} from "./schema"

export interface MatchableAutomation {
  id: string
  name: string
  definition: AutomationDefinition
  mode: ExecutionMode
  priority: number
  status: "draft" | "active" | "paused"
  activatedAt: Date | null
  version: number
  createdAt: Date
}

export interface Interaction {
  kind: TriggerType
  text: string
  occurredAt: Date
  /** Internal media row id for comments. */
  mediaId: string | null
}

export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

function stripEdgePunctuation(text: string): string {
  return text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Deterministic keyword check. `exact` means the whole message is the keyword (ignoring case and
 * surrounding punctuation); `contains` means it appears as a whole word or phrase.
 */
export function matchesKeywords(rule: KeywordRule, text: string): boolean {
  const normalized = normalizeText(text)
  const bare = stripEdgePunctuation(normalized)
  return rule.terms.some((term) => {
    const needle = stripEdgePunctuation(normalizeText(term))
    if (!needle) return false
    if (rule.match === "exact") return bare === needle
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(needle)}(?![\\p{L}\\p{N}])`, "u")
    return pattern.test(normalized)
  })
}

export type CandidateExclusion =
  | "not_active"
  | "wrong_trigger"
  | "before_activation"
  | "different_post"
  | "keyword_not_matched"

export function exclusionFor(
  automation: MatchableAutomation,
  interaction: Interaction
): CandidateExclusion | null {
  const { definition } = automation
  if (automation.status !== "active") return "not_active"
  if (definition.trigger !== interaction.kind) return "wrong_trigger"
  // Activation boundary: an automation never acts on anything that happened before it was switched on.
  if (!automation.activatedAt || interaction.occurredAt.getTime() < automation.activatedAt.getTime()) {
    return "before_activation"
  }
  if (
    interaction.kind === "comment" &&
    definition.mediaScope.type === "selected" &&
    (!interaction.mediaId || !definition.mediaScope.mediaIds.includes(interaction.mediaId))
  ) {
    return "different_post"
  }
  // An explicit keyword is a hard requirement; semantic matching never overrides it.
  if (definition.keywords && !matchesKeywords(definition.keywords, interaction.text)) {
    return "keyword_not_matched"
  }
  return null
}

function specificity(automation: MatchableAutomation): number {
  let score = 0
  if (isHandoffAutomation(automation.definition)) score += 100
  if (automation.definition.mediaScope.type === "selected") score += 10
  return score
}

/**
 * Automations that may respond to this interaction, most authoritative first: human handoff rules,
 * then post-specific automations, then the owner's priority, then keyword rules, then oldest.
 */
export function findCandidates(
  automations: MatchableAutomation[],
  interaction: Interaction
): MatchableAutomation[] {
  return automations
    .filter((automation) => exclusionFor(automation, interaction) === null)
    .sort((a, b) => {
      const bySpecificity = specificity(b) - specificity(a)
      if (bySpecificity !== 0) return bySpecificity
      if (a.priority !== b.priority) return b.priority - a.priority
      const byKeywords = Number(Boolean(b.definition.keywords)) - Number(Boolean(a.definition.keywords))
      if (byKeywords !== 0) return byKeywords
      return a.createdAt.getTime() - b.createdAt.getTime()
    })
}
