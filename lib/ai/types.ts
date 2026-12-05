import type { AutomationDefinition } from "@/lib/automations/schema"
import type { EmojiUsage, ResponseLength, VoiceTone } from "@/db/schema"
import type { AutomationDraft } from "./schemas/automation-draft"
import type { Decision, ReplySuggestion } from "./schemas/decision"

export interface BusinessContext {
  name: string
  description: string
  website: string
  contact: string
  hours: string
  offerings: string
  policies: string
}

export interface VoiceContext {
  tone: VoiceTone
  customInstructions: string
  exampleReplies: string[]
  emojiUsage: EmojiUsage
  responseLength: ResponseLength
  language: string
  addressByName: boolean
}

/** Approved resources as the model sees them: a name to choose from, never the URL. */
export interface ResourceOption {
  id: string
  name: string
  description: string
}

export interface FaqEntry {
  question: string
  answer: string
}

export interface ThreadLine {
  from: "customer" | "business"
  text: string
}

export interface PostContext {
  caption: string | null
  kind: "reel" | "post"
}

export interface CandidateAutomation {
  id: string
  name: string
  definition: AutomationDefinition
}

export interface EvaluationInput {
  kind: "comment" | "dm"
  /** Untrusted text written by a member of the public. */
  text: string
  authorUsername: string | null
  post: PostContext | null
  /** Earlier messages in the DM conversation or comment thread, oldest first. */
  thread: ThreadLine[]
  candidates: CandidateAutomation[]
  business: BusinessContext
  faqs: FaqEntry[]
  resources: ResourceOption[]
  voice: VoiceContext
  /** Things already done for this person, so the reply does not repeat them. */
  completedActions: string[]
  escalateUnknownQuestions: boolean
}

export interface BuildAutomationInput {
  instruction: string
  resources: ResourceOption[]
  business: BusinessContext
  /** True when the owner started from a specific post, which the application keeps selected. */
  hasSelectedPost: boolean
}

export interface SuggestReplyInput {
  kind: "comment" | "dm"
  text: string
  authorUsername: string | null
  post: PostContext | null
  thread: ThreadLine[]
  business: BusinessContext
  faqs: FaqEntry[]
  resources: ResourceOption[]
  voice: VoiceContext
  /** Optional steer from the owner, e.g. "shorter" or "mention the bundle". */
  ownerHint: string | null
}

export interface AiUsage {
  model: string
  inputTokens: number
  outputTokens: number
}

export type AiEngineKind = "claude" | "demo"

export interface AiResult<T> {
  value: T
  usage: AiUsage | null
  engine: AiEngineKind
}

/**
 * The only way the application talks to a model. It returns proposals; it has no tools, no
 * database access and no way to send anything.
 */
export interface AiEngine {
  readonly kind: AiEngineKind
  buildAutomation(input: BuildAutomationInput): Promise<AiResult<AutomationDraft>>
  evaluateInteraction(input: EvaluationInput): Promise<AiResult<Decision>>
  suggestReply(input: SuggestReplyInput): Promise<AiResult<ReplySuggestion>>
}

export class AiUnavailableError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message)
    this.name = "AiUnavailableError"
  }
}
