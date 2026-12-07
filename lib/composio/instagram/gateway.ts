import type { InstagramGateway } from "@/lib/instagram/types"
import type { ComposioClient } from "../client"
import { getConnectedAccount } from "../connections"
import { createComposioExecutor } from "../executor"
import type { SessionTarget } from "../sessions"
import { getCommentReplies, getMediaComments, replyToComment } from "./comments"
import { listInstagramMedia } from "./media"
import { getConversationMessages, listConversations, sendDirectMessage } from "./messages"
import { sendPrivateCommentReply } from "./private-replies"
import { getInstagramProfile } from "./profile"
import { enableMessageDelivery } from "./subscriptions"

/** Live Instagram access for one connected account, entirely through Composio. */
export function createComposioInstagramGateway(
  client: ComposioClient,
  target: SessionTarget
): InstagramGateway {
  const executor = createComposioExecutor(client, target)
  return {
    kind: "composio",
    getProfile: () => getInstagramProfile(executor),
    listMedia: (options) => listInstagramMedia(executor, options),
    getMediaComments: (mediaId, options) => getMediaComments(executor, mediaId, options),
    getCommentReplies: (commentId, options) => getCommentReplies(executor, commentId, options),
    replyToComment: (commentId, message) => replyToComment(executor, commentId, message),
    listConversations: (options) => listConversations(executor, options),
    getConversationMessages: (conversationId, options) =>
      getConversationMessages(executor, conversationId, options),
    sendDirectMessage: (recipientId, text) => sendDirectMessage(executor, recipientId, text),
    sendPrivateCommentReply: (commentId, text) => sendPrivateCommentReply(executor, commentId, text),
    enableMessageDelivery: () => enableMessageDelivery(executor),
    async getConnectionStatus() {
      const account = await getConnectedAccount(client, target.connectedAccountId)
      return { state: account.state, reason: account.reason }
    },
  }
}
