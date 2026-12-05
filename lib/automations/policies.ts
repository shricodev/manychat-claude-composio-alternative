import type { ConnectionRowStatus, ConversationStatus } from "@/db/schema"

export type SkipReason =
  | "paused"
  | "connection_unavailable"
  | "own_content"
  | "opted_out"
  | "human_takeover"
  | "awaiting_owner"
  | "superseded"
  | "window_closed"
  | "not_actionable"
  | "no_automation"

export interface PreflightInput {
  automationPaused: boolean
  connectionStatus: ConnectionRowStatus
  isOwn: boolean
  hasText: boolean
  contactOptedOut: boolean
  /** DM only. */
  conversation?: {
    status: ConversationStatus
    statusReason: string | null
    /** A newer inbound message exists, so this one is no longer the one to answer. */
    superseded: boolean
    windowOpen: boolean
  }
}

/**
 * Deterministic gates checked before any model call. The first reason that applies wins; null
 * means the interaction may be evaluated.
 */
export function preflight(input: PreflightInput): SkipReason | null {
  if (input.isOwn) return "own_content"
  if (input.automationPaused) return "paused"
  if (input.connectionStatus !== "active") return "connection_unavailable"
  if (input.contactOptedOut) return "opted_out"
  if (!input.hasText) return "not_actionable"
  const conversation = input.conversation
  if (conversation) {
    if (conversation.status === "human_takeover") return "human_takeover"
    // An escalated conversation stays with the owner; a pending draft does not block new messages.
    if (conversation.status === "needs_review" && conversation.statusReason !== "draft") return "awaiting_owner"
    if (conversation.superseded) return "superseded"
    if (!conversation.windowOpen) return "window_closed"
  }
  return null
}

const OPT_OUT = /^(stop|unsubscribe|opt ?out|stop messaging me|don'?t (message|dm|contact) me)[.! ]*$/i

/** Explicit opt-out wording that is honoured without asking the model. */
export function isOptOutMessage(text: string): boolean {
  return OPT_OUT.test(text.trim())
}

export const SKIP_EXPLANATIONS: Record<SkipReason, string> = {
  paused: "Automations were paused.",
  connection_unavailable: "The Instagram connection needs attention.",
  own_content: "This was written by your own account.",
  opted_out: "This person asked not to be contacted.",
  human_takeover: "You are handling this conversation yourself.",
  awaiting_owner: "This conversation is waiting for you.",
  superseded: "A newer message arrived in the same conversation.",
  window_closed: "Instagram's 24-hour reply window had already closed.",
  not_actionable: "The message had no text to respond to.",
  no_automation: "No active automation applies.",
}

/** Idempotency key for an outbound action. See the note on `execution_actions.idempotency_key`. */
export function idempotencyKey(input: {
  connectionId: string
  kind: "comment" | "message"
  externalInteractionId: string
  actionType: string
}): string {
  return [input.connectionId, input.kind, input.externalInteractionId, input.actionType].join(":")
}

export const MAX_ACTION_ATTEMPTS = 3
export const MAX_EVENT_ATTEMPTS = 3

/** Exponential backoff with full jitter. */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(5 * 60_000, 15_000 * 2 ** Math.max(0, attempt - 1))
  return Math.round(ceiling / 2 + (ceiling / 2) * random())
}
