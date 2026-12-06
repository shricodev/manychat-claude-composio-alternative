import { AiUnavailableError } from "@/lib/ai/types"
import { ConfigError } from "@/lib/config/env"
import { log } from "@/lib/log"

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data })
export const done: ActionResult = { ok: true, data: undefined }
export const failed = (error: string): { ok: false; error: string } => ({ ok: false, error })

/** Turns an assistant failure into something an owner can act on. */
export function aiFailure(error: unknown, workspaceId: string): { ok: false; error: string } {
  if (error instanceof ConfigError) {
    return failed("The assistant isn't set up for this deployment yet. Ask the application administrator to add an Anthropic API key.")
  }
  if (error instanceof AiUnavailableError) {
    log.warn("ai.unavailable", { workspaceId, retryable: error.retryable })
    return failed(
      error.retryable
        ? "The assistant is busy right now. Try again in a moment."
        : "The assistant couldn't complete that. Try rephrasing, or try again shortly."
    )
  }
  log.error("ai.unexpected_error", { workspaceId, message: error instanceof Error ? error.message : String(error) })
  return failed("Something went wrong while asking the assistant. Please try again.")
}
