const HOUR = 60 * 60 * 1000

/** Instagram's standard messaging window after a person's last message. */
export const DM_WINDOW_MS = 24 * HOUR
/** Stop a little early so a reply queued near the deadline is not rejected by Instagram. */
const DM_WINDOW_SAFETY_MS = 5 * 60 * 1000
/** A private reply must be sent within 7 days of the comment. */
export const PRIVATE_REPLY_WINDOW_MS = 7 * 24 * HOUR
const PRIVATE_REPLY_SAFETY_MS = 10 * 60 * 1000

export interface DmWindow {
  open: boolean
  expiresAt: Date | null
}

/**
 * Whether an automated or manual DM may be sent. The app never uses the human-agent tag to extend
 * this window.
 */
export function dmWindow(lastInboundAt: Date | null, now: Date): DmWindow {
  if (!lastInboundAt) return { open: false, expiresAt: null }
  const expiresAt = new Date(lastInboundAt.getTime() + DM_WINDOW_MS)
  return { open: now.getTime() < expiresAt.getTime() - DM_WINDOW_SAFETY_MS, expiresAt }
}

export type PrivateReplyBlock = "own_comment" | "too_old" | "already_attempted"

export interface PrivateReplyEligibility {
  eligible: boolean
  blockedBy: PrivateReplyBlock | null
  expiresAt: Date
}

export function privateReplyEligibility(
  comment: {
    publishedAt: Date
    privateReplyStatus: "none" | "claimed" | "sent" | "failed" | "uncertain"
    isOwn: boolean
  },
  now: Date
): PrivateReplyEligibility {
  const expiresAt = new Date(comment.publishedAt.getTime() + PRIVATE_REPLY_WINDOW_MS)
  const blockedBy: PrivateReplyBlock | null = comment.isOwn
    ? "own_comment"
    : comment.privateReplyStatus !== "none"
      ? // Instagram allows a single private reply per comment, so any earlier attempt ends it.
        "already_attempted"
      : now.getTime() >= expiresAt.getTime() - PRIVATE_REPLY_SAFETY_MS
        ? "too_old"
        : null
  return { eligible: blockedBy === null, blockedBy, expiresAt }
}

const BLOCK_MESSAGES: Record<PrivateReplyBlock, string> = {
  own_comment: "This is your own comment.",
  too_old: "Instagram only allows a private reply within 7 days of the comment.",
  already_attempted: "Instagram allows one private reply per comment, and one was already sent or attempted.",
}

export function describePrivateReplyBlock(block: PrivateReplyBlock): string {
  return BLOCK_MESSAGES[block]
}
