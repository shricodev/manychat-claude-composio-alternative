import { createAnthropic } from "@ai-sdk/anthropic"
import { APICallError, NoObjectGeneratedError, Output, generateText } from "ai"
import type { z } from "zod"
import { env, requireEnv } from "@/lib/config/env"
import { BUILD_AUTOMATION_SYSTEM, buildAutomationPrompt } from "./prompts/build-automation"
import { EVALUATE_SYSTEM, buildEvaluatePrompt } from "./prompts/evaluate"
import { SUGGEST_REPLY_SYSTEM, buildSuggestReplyPrompt } from "./prompts/suggest-reply"
import { automationDraftSchema } from "./schemas/automation-draft"
import { clampDecision, decisionSchema, replySuggestionSchema } from "./schemas/decision"
import { AiUnavailableError, type AiEngine, type AiResult } from "./types"

type Effort = "low" | "medium"

interface StructuredCall<S extends z.ZodType> {
  system: string
  prompt: string
  schema: S
  effort: Effort
  maxOutputTokens: number
}

/** Models that accept the server-side refusal fallback, per Anthropic's model documentation. */
function supportsRefusalFallback(model: string): boolean {
  return /^claude-(sonnet-5-5|opus-5|fable-5-[12])/.test(model)
}

export function createClaudeEngine(): AiEngine {
  const model = env().ANTHROPIC_MODEL
  const anthropic = createAnthropic({ apiKey: requireEnv.anthropicApiKey() })

  async function callStructured<S extends z.ZodType>(call: StructuredCall<S>): Promise<AiResult<z.infer<S>>> {
    try {
      const result = await generateText({
        model: anthropic(model),
        system: call.system,
        prompt: call.prompt,
        output: Output.object({ schema: call.schema }),
        // Thinking is always on for current models and counts against this ceiling.
        maxOutputTokens: call.maxOutputTokens,
        maxRetries: 2,
        providerOptions: {
          anthropic: {
            effort: call.effort,
            structuredOutputMode: "outputFormat",
            // If a safety classifier declines the request, Anthropic re-runs it on a fallback
            // model in the same call instead of returning nothing.
            ...(supportsRefusalFallback(model)
              ? { fallbacks: "default" as const, anthropicBeta: ["server-side-fallback-2026-07-01"] }
              : {}),
          },
        },
      })
      return {
        value: result.output as z.infer<S>,
        engine: "claude",
        usage: {
          model,
          inputTokens: result.usage.inputTokens ?? 0,
          outputTokens: result.usage.outputTokens ?? 0,
        },
      }
    } catch (error) {
      throw toAiError(error)
    }
  }

  return {
    kind: "claude",
    buildAutomation: (input) =>
      callStructured({
        system: BUILD_AUTOMATION_SYSTEM,
        prompt: buildAutomationPrompt(input),
        schema: automationDraftSchema,
        effort: "medium",
        maxOutputTokens: 8000,
      }),
    evaluateInteraction: async (input) => {
      const result = await callStructured({
        system: EVALUATE_SYSTEM,
        prompt: buildEvaluatePrompt(input),
        schema: decisionSchema,
        effort: "low",
        maxOutputTokens: 6000,
      })
      return { ...result, value: clampDecision(result.value) }
    },
    suggestReply: (input) =>
      callStructured({
        system: SUGGEST_REPLY_SYSTEM,
        prompt: buildSuggestReplyPrompt(input),
        schema: replySuggestionSchema,
        effort: "low",
        maxOutputTokens: 4000,
      }),
  }
}

function toAiError(error: unknown): AiUnavailableError {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? 0
    if (status === 401 || status === 403) {
      return new AiUnavailableError("The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.", false)
    }
    if (status === 404) {
      return new AiUnavailableError(
        `The model "${env().ANTHROPIC_MODEL}" is not available to this API key. Check ANTHROPIC_MODEL.`,
        false
      )
    }
    if (status === 429 || status >= 500) {
      return new AiUnavailableError("Claude is temporarily busy. This will be retried.", true)
    }
    return new AiUnavailableError(`Claude rejected the request (${status}).`, false)
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    // Includes a refusal or a cut-off response: there is no usable decision, so a person decides.
    return new AiUnavailableError("Claude did not return a usable answer for this message.", false)
  }
  const message = error instanceof Error ? error.message : "Unknown error"
  return new AiUnavailableError(`Could not reach Claude: ${message}`, true)
}
