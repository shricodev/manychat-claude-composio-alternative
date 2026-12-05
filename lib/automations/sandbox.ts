import type { AiEngine, AiEngineKind, PostContext } from "@/lib/ai/types"
import type { CapabilityState } from "@/lib/instagram/capabilities"
import type { KnowledgeBase } from "@/lib/knowledge/queries"
import type { WorkspaceSettings } from "@/lib/workspace/settings"
import { buildEvaluationInput } from "./context"
import { exclusionFor, type MatchableAutomation } from "./matcher"
import type { AutomationDefinition, ExecutionMode } from "./schema"
import { validateDecision, type PlannedAction } from "./validator"

export interface SandboxInput {
  automation: { id: string | null; name: string; definition: AutomationDefinition; mode: ExecutionMode }
  sampleText: string
  post: PostContext | null
  knowledge: KnowledgeBase
  settings: WorkspaceSettings
  privateReplies: CapabilityState
}

export interface SandboxResult {
  matches: boolean
  /** Plain-language explanation of the result. */
  explanation: string
  intent: string | null
  outcome: "execute" | "review" | "escalate" | "ignore"
  actions: Array<Pick<PlannedAction, "type" | "text" | "dependsOn" | "fallbackText" | "requiresApproval">>
  notes: string[]
  engine: AiEngineKind | null
}

/**
 * Evaluates a sample comment or message against one automation exactly as the engine would, but
 * has no gateway and writes nothing: it cannot send or store anything.
 */
export async function testAutomation(ai: AiEngine, input: SandboxInput): Promise<SandboxResult> {
  const { definition } = input.automation
  const text = input.sampleText.trim()
  const candidate: MatchableAutomation = {
    id: input.automation.id ?? "test-automation",
    name: input.automation.name,
    definition,
    mode: input.automation.mode,
    priority: 0,
    status: "active",
    activatedAt: new Date(0),
    version: 1,
    createdAt: new Date(0),
  }
  const exclusion = exclusionFor(candidate, {
    kind: definition.trigger,
    text,
    occurredAt: new Date(),
    // The sample is treated as arriving on a post this automation covers.
    mediaId: definition.mediaScope.type === "selected" ? definition.mediaScope.mediaIds[0] : null,
  })
  if (exclusion === "keyword_not_matched") {
    return {
      matches: false,
      explanation: `This would not trigger the automation because it doesn't ${
        definition.keywords?.match === "exact" ? "exactly match" : "contain"
      } your keyword (${definition.keywords?.terms.join(", ")}).`,
      intent: null,
      outcome: "ignore",
      actions: [],
      notes: [],
      engine: null,
    }
  }

  const result = await ai.evaluateInteraction(
    buildEvaluationInput(
      {
        kind: definition.trigger,
        text,
        authorUsername: "sample_user",
        post: definition.trigger === "comment" ? input.post : null,
        thread: [],
        completedActions: [],
      },
      [candidate],
      input.knowledge,
      input.settings
    )
  )
  const validated = validateDecision({
    decision: result.value,
    candidates: [candidate],
    resources: input.knowledge.resources.map(({ id, name, url }) => ({ id, name, url })),
    settings: input.settings,
    privateReplies: input.privateReplies,
    disclose: input.settings.discloseAutomation,
  })
  const matches = validated.outcome !== "ignore"
  const explanation =
    validated.outcome === "execute"
      ? "This matches, and the reply below would be sent automatically."
      : validated.outcome === "review"
        ? "This matches. The reply below would wait for your approval before anything is sent."
        : validated.outcome === "escalate"
          ? "This would be handed to you instead of answered."
          : "This would not get a reply."
  return {
    matches,
    explanation: validated.summary ? `${explanation} ${validated.summary}` : explanation,
    intent: validated.intent,
    outcome: validated.outcome,
    actions: validated.actions.map(({ type, text: replyText, dependsOn, fallbackText, requiresApproval }) => ({
      type,
      text: replyText,
      dependsOn,
      fallbackText,
      requiresApproval,
    })),
    notes: validated.notes,
    engine: result.engine,
  }
}
