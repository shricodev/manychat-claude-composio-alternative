import {
  InstagramError,
  classifyInstagramFailure,
  parseProviderCodes,
  toInstagramError,
} from "@/lib/instagram/errors"
import type { PrivateReplyResult } from "@/lib/instagram/types"
import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_GRAPH_VERSION } from "../sessions"
import { parseToolData } from "./parse"
import { sendMessageResultSchema } from "./schemas"

/**
 * The single endpoint this module is allowed to call through Composio's authenticated proxy.
 * Instagram Login tokens are served from graph.instagram.com, the same host the toolkit uses.
 */
const PRIVATE_REPLY_ENDPOINT = `https://graph.instagram.com/${INSTAGRAM_GRAPH_VERSION}/me/messages`

/**
 * Sends Meta's "private reply" to a commenter. The Composio Instagram toolkit has no tool for
 * this: INSTAGRAM_SEND_TEXT_MESSAGE only accepts an Instagram-scoped user id and rejects
 * `comment_id`. The request therefore goes through Composio's proxy, which injects the connected
 * account's credentials server-side. The direct proxy call is used (not the session one) because a
 * session with a tool allow-list refuses proxy requests, and because it pins `connectedAccountId`.
 *
 * Meta allows one private reply per comment, within 7 days of the comment. Callers enforce both
 * before reaching this function; Meta enforces them again.
 */
export async function sendPrivateCommentReply(
  executor: ComposioExecutor,
  commentId: string,
  text: string
): Promise<PrivateReplyResult> {
  let response: Awaited<ReturnType<ComposioExecutor["client"]["tools"]["proxyExecute"]>>
  try {
    response = await executor.client.tools.proxyExecute({
      endpoint: PRIVATE_REPLY_ENDPOINT,
      method: "POST",
      connectedAccountId: executor.connectedAccountId,
      body: { recipient: { comment_id: commentId }, message: { text } },
    })
  } catch (error) {
    throw toInstagramError(error, true)
  }

  // Proxy calls return upstream failures in `status`/`data` instead of throwing.
  if (response.status < 200 || response.status >= 300) {
    const message = describeProxyFailure(response.status, response.data)
    const { code, subcode } = parseProviderCodes(message)
    throw new InstagramError({
      category: classifyInstagramFailure({ message, httpStatus: response.status, isWrite: true }),
      message,
      httpStatus: response.status,
      providerCode: code,
      providerSubcode: subcode,
    })
  }

  const result = parseToolData(sendMessageResultSchema, response.data, {
    tool: "private reply",
    logId: null,
  })
  return { externalId: result.message_id, recipientId: result.recipient_id ?? null, logId: null }
}

function describeProxyFailure(status: number, data: unknown): string {
  const body = typeof data === "string" ? data : JSON.stringify(data ?? {})
  return `Instagram returned ${status} for a private reply: ${body.slice(0, 500)}`
}
