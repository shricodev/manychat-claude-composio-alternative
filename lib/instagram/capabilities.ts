export type CapabilityState = "available" | "unverified" | "missing"

/**
 * What a connected account can actually do. An OAuth connection existing does not mean any of
 * these work, so each is tracked on its own. Reads are probed when the account connects. Writes
 * cannot be probed without sending something, so they stay `unverified` until a real send
 * succeeds (`available`) or Instagram refuses it for permission reasons (`missing`).
 */
export interface Capabilities {
  profile: CapabilityState
  media: CapabilityState
  readComments: CapabilityState
  readMessages: CapabilityState
  replyToComments: CapabilityState
  sendMessages: CapabilityState
  privateReplies: CapabilityState
}

export type CapabilityKey = keyof Capabilities

export const unverifiedCapabilities: Capabilities = {
  profile: "unverified",
  media: "unverified",
  readComments: "unverified",
  readMessages: "unverified",
  replyToComments: "unverified",
  sendMessages: "unverified",
  privateReplies: "unverified",
}

export const allCapabilitiesAvailable: Capabilities = {
  profile: "available",
  media: "available",
  readComments: "available",
  readMessages: "available",
  replyToComments: "available",
  sendMessages: "available",
  privateReplies: "available",
}

export const capabilityLabels: Record<CapabilityKey, string> = {
  profile: "Read account profile",
  media: "Read posts and reels",
  readComments: "Read comments",
  readMessages: "Read direct messages",
  replyToComments: "Reply to comments",
  sendMessages: "Reply to direct messages",
  privateReplies: "Send a private reply to a commenter",
}

export function parseCapabilities(value: unknown): Capabilities {
  const result = { ...unverifiedCapabilities }
  if (typeof value !== "object" || value === null) return result
  for (const key of Object.keys(result) as CapabilityKey[]) {
    const state = (value as Record<string, unknown>)[key]
    if (state === "available" || state === "unverified" || state === "missing") result[key] = state
  }
  return result
}
