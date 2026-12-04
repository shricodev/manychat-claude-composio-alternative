import type { ComposioClient } from "./client"

export const INSTAGRAM_TOOLKIT = "instagram"

/** Graph API version the Composio Instagram tools default to; the private-reply proxy call matches it. */
export const INSTAGRAM_GRAPH_VERSION = "v21.0"

/**
 * The only Instagram tools the backend may run. The session is created with this allow-list, so
 * nothing else in the toolkit (publishing, deleting comments, messenger profile) is reachable.
 */
export const INSTAGRAM_TOOLS = {
  getUserInfo: "INSTAGRAM_GET_USER_INFO",
  getUserMedia: "INSTAGRAM_GET_IG_USER_MEDIA",
  getMedia: "INSTAGRAM_GET_IG_MEDIA",
  getMediaComments: "INSTAGRAM_GET_IG_MEDIA_COMMENTS",
  getCommentReplies: "INSTAGRAM_GET_IG_COMMENT_REPLIES",
  postCommentReply: "INSTAGRAM_POST_IG_COMMENT_REPLIES",
  listConversations: "INSTAGRAM_LIST_ALL_CONVERSATIONS",
  listMessages: "INSTAGRAM_LIST_ALL_MESSAGES",
  getConversation: "INSTAGRAM_GET_CONVERSATION",
  sendTextMessage: "INSTAGRAM_SEND_TEXT_MESSAGE",
  enableWebhookSubscriptions: "INSTAGRAM_ENABLE_WEBHOOK_SUBSCRIPTIONS",
  listSubscribedApps: "INSTAGRAM_LIST_SUBSCRIBED_APPS",
} as const

export type InstagramToolSlug = (typeof INSTAGRAM_TOOLS)[keyof typeof INSTAGRAM_TOOLS]

export type InstagramSession = Awaited<ReturnType<ComposioClient["sessions"]["create"]>>

export interface SessionTarget {
  composioUserId: string
  connectedAccountId: string
  /** Previously stored session id for this connection, if any. */
  sessionId?: string | null
  /** Called when a new session had to be created so the caller can persist its id. */
  onSessionCreated?: (sessionId: string) => Promise<void> | void
}

const openSessions = new Map<string, Promise<InstagramSession>>()

/**
 * Returns a session pinned to exactly one connected account. A pinned account never falls back to
 * another one, which is what keeps a workspace from acting on someone else's Instagram.
 */
export function openInstagramSession(
  client: ComposioClient,
  target: SessionTarget
): Promise<InstagramSession> {
  const cacheKey = `${target.composioUserId}:${target.connectedAccountId}`
  const existing = openSessions.get(cacheKey)
  if (existing) return existing

  const opening = resolveSession(client, target).catch((error) => {
    openSessions.delete(cacheKey)
    throw error
  })
  openSessions.set(cacheKey, opening)
  return opening
}

export function forgetInstagramSession(composioUserId: string, connectedAccountId: string) {
  openSessions.delete(`${composioUserId}:${connectedAccountId}`)
}

async function resolveSession(
  client: ComposioClient,
  target: SessionTarget
): Promise<InstagramSession> {
  if (target.sessionId) {
    try {
      return await client.sessions.use(target.sessionId)
    } catch {
      // The stored session is gone or unusable; fall through and create a fresh one.
    }
  }

  const session = await client.sessions.create(target.composioUserId, {
    toolkits: [INSTAGRAM_TOOLKIT],
    tools: { [INSTAGRAM_TOOLKIT]: { enable: Object.values(INSTAGRAM_TOOLS) } },
    connectedAccounts: { [INSTAGRAM_TOOLKIT]: [target.connectedAccountId] },
    manageConnections: false,
  })
  await target.onSessionCreated?.(session.sessionId)
  return session
}
