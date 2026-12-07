export interface Page<T> {
  items: T[]
  nextCursor: string | null
}

export interface IgProfile {
  /** App-scoped id returned as `id` on /me. */
  id: string
  /** Professional account id (`user_id`); matches webhook entry ids and message participants. */
  userId: string
  username: string
  name: string | null
  accountType: string | null
  profilePictureUrl: string | null
  followersCount: number | null
  mediaCount: number | null
}

export type IgMediaType = "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | "UNKNOWN"

export interface IgMedia {
  id: string
  caption: string | null
  mediaType: IgMediaType
  mediaProductType: string | null
  mediaUrl: string | null
  thumbnailUrl: string | null
  permalink: string | null
  timestamp: Date
  commentsCount: number | null
  likeCount: number | null
}

export interface IgComment {
  id: string
  text: string
  username: string | null
  fromId: string | null
  timestamp: Date
  parentId: string | null
  hidden: boolean
  likeCount: number | null
  replies: IgComment[]
}

export interface IgParticipant {
  id: string
  username: string | null
}

export interface IgConversation {
  id: string
  updatedTime: Date
  participants: IgParticipant[]
}

export interface IgMessage {
  id: string
  createdTime: Date
  text: string | null
  fromId: string
  fromUsername: string | null
  toIds: string[]
  hasAttachments: boolean
}

export interface WriteResult {
  /** Identifier Instagram assigned to the created comment or message. */
  externalId: string
  /** Composio execution log id, kept so a failure can be traced in Composio's logs. */
  logId: string | null
}

export interface PrivateReplyResult extends WriteResult {
  /** Instagram-scoped id of the commenter, returned by Meta on a successful private reply. */
  recipientId: string | null
}

export type ConnectionState =
  | "active"
  | "pending"
  | "expired"
  | "revoked"
  | "failed"
  | "disabled"
  | "not_found"

export interface ConnectionStatus {
  state: ConnectionState
  reason: string | null
}

export interface PageOptions {
  after?: string | null
  limit?: number
}

/**
 * Every Instagram read and write the app performs. The live implementation runs on Composio;
 * the demo implementation only touches simulated rows.
 */
export interface InstagramGateway {
  readonly kind: "composio" | "demo"
  getProfile(): Promise<IgProfile>
  listMedia(options?: PageOptions): Promise<Page<IgMedia>>
  getMediaComments(mediaId: string, options?: PageOptions): Promise<Page<IgComment>>
  getCommentReplies(commentId: string, options?: PageOptions): Promise<Page<IgComment>>
  replyToComment(commentId: string, message: string): Promise<WriteResult>
  listConversations(options?: PageOptions): Promise<Page<IgConversation>>
  getConversationMessages(conversationId: string, options?: PageOptions): Promise<Page<IgMessage>>
  sendDirectMessage(recipientId: string, text: string): Promise<WriteResult>
  sendPrivateCommentReply(commentId: string, text: string): Promise<PrivateReplyResult>
  /** Turns on message delivery for the account, which Instagram requires before DMs can be answered. */
  enableMessageDelivery(): Promise<void>
  getConnectionStatus(): Promise<ConnectionStatus>
}
