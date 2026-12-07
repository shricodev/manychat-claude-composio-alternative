import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import type { Capabilities } from "@/lib/instagram/capabilities"
import { createdAt, updatedAt, workspaces } from "./core"

export type ConnectionRowStatus =
  | "pending"
  | "active"
  | "expired"
  | "revoked"
  | "failed"
  | "unsupported"
  | "disconnected"

export const instagramConnections = pgTable(
  "instagram_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"composio" | "demo">().notNull(),
    composioUserId: text("composio_user_id"),
    /** Composio connected-account id. While `pending` this is the id of the unverified request. */
    composioConnectedAccountId: text("composio_connected_account_id"),
    composioSessionId: text("composio_session_id"),
    /** Instagram professional account id (`user_id`). */
    igAccountId: text("ig_account_id"),
    igAppScopedId: text("ig_app_scoped_id"),
    username: text("username"),
    displayName: text("display_name"),
    profilePictureUrl: text("profile_picture_url"),
    accountType: text("account_type"),
    status: text("status").$type<ConnectionRowStatus>().notNull().default("pending"),
    statusReason: text("status_reason"),
    capabilities: jsonb("capabilities").$type<Capabilities>().notNull().default({} as Capabilities),
    /** Activation boundary: nothing seen before this moment is ever treated as a new interaction. */
    initialSyncCompletedAt: timestamp("initial_sync_completed_at", { withTimezone: true }),
    /** When the account was subscribed to message delivery. Only DMs received after this open a reply window. */
    messagingEnabledAt: timestamp("messaging_enabled_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastSyncError: text("last_sync_error"),
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("connections_workspace_idx").on(table.workspaceId),
    uniqueIndex("connections_composio_account_idx")
      .on(table.composioConnectedAccountId)
      .where(sql`${table.composioConnectedAccountId} is not null`),
  ]
)

export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    caption: text("caption"),
    mediaType: text("media_type").notNull().default("UNKNOWN"),
    mediaProductType: text("media_product_type"),
    mediaUrl: text("media_url"),
    thumbnailUrl: text("thumbnail_url"),
    permalink: text("permalink"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    commentsCount: integer("comments_count"),
    likeCount: integer("like_count"),
    lastCommentSyncAt: timestamp("last_comment_sync_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("media_external_idx").on(table.connectionId, table.externalId),
    index("media_workspace_published_idx").on(table.workspaceId, table.publishedAt),
  ]
)

/** People who interacted with the connected account. Only what the product needs is kept. */
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    /** Instagram-scoped id, or `username:<handle>` when Instagram only returned a username. */
    externalId: text("external_id").notNull(),
    username: text("username"),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("contacts_external_idx").on(table.connectionId, table.externalId)]
)

export type ConversationStatus = "ai_active" | "human_takeover" | "needs_review" | "resolved"

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    status: text("status").$type<ConversationStatus>().notNull().default("ai_active"),
    statusReason: text("status_reason"),
    unread: boolean("unread").notNull().default(false),
    handledBy: text("handled_by").$type<"ai" | "human">(),
    /** Start of Instagram's 24-hour standard messaging window. */
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessagePreview: text("last_message_preview"),
    lastIntent: text("last_intent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("conversations_external_idx").on(table.connectionId, table.externalId),
    index("conversations_inbox_idx").on(table.workspaceId, table.lastMessageAt),
  ]
)

export type MessageSenderType = "customer" | "ai" | "owner" | "owner_native"
export type DeliveryState = "pending" | "sent" | "failed" | "uncertain"

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    /** Null until Instagram confirms an outbound message. */
    externalId: text("external_id"),
    direction: text("direction").$type<"inbound" | "outbound">().notNull(),
    senderType: text("sender_type").$type<MessageSenderType>().notNull(),
    text: text("text"),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    deliveryState: text("delivery_state").$type<DeliveryState>().notNull().default("sent"),
    failureReason: text("failure_reason"),
    actionId: uuid("action_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("messages_external_idx")
      .on(table.conversationId, table.externalId)
      .where(sql`${table.externalId} is not null`),
    index("messages_conversation_idx").on(table.conversationId, table.sentAt),
  ]
)

export type PrivateReplyStatus = "none" | "claimed" | "sent" | "failed" | "uncertain"

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** External id of the top-level comment this one replies to; null for top-level comments. */
    parentExternalId: text("parent_external_id"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    authorUsername: text("author_username"),
    authorExternalId: text("author_external_id"),
    text: text("text").notNull().default(""),
    /** Written by the connected account itself (natively or through the app). Never processed. */
    isOwn: boolean("is_own").notNull().default(false),
    senderType: text("sender_type").$type<MessageSenderType>().notNull().default("customer"),
    deliveryState: text("delivery_state").$type<DeliveryState>().notNull().default("sent"),
    failureReason: text("failure_reason"),
    actionId: uuid("action_id"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    unread: boolean("unread").notNull().default(false),
    needsAttention: boolean("needs_attention").notNull().default(false),
    attentionReason: text("attention_reason"),
    handledBy: text("handled_by").$type<"ai" | "human">(),
    lastIntent: text("last_intent"),
    /**
     * Meta allows one private reply per comment. `claimed` is set with a conditional update before
     * the send so two workers can never both attempt it.
     */
    privateReplyStatus: text("private_reply_status").$type<PrivateReplyStatus>().notNull().default("none"),
    privateReplyAt: timestamp("private_reply_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("comments_external_idx").on(table.connectionId, table.externalId),
    index("comments_inbox_idx").on(table.workspaceId, table.lastActivityAt),
    index("comments_media_idx").on(table.mediaId, table.publishedAt),
    index("comments_parent_idx").on(table.connectionId, table.parentExternalId),
  ]
)

export const syncCheckpoints = pgTable(
  "sync_checkpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    scope: text("scope").$type<"media" | "comments" | "conversations" | "messages">().notNull(),
    /** Media or conversation external id the checkpoint belongs to; empty for account-level scopes. */
    scopeKey: text("scope_key").notNull().default(""),
    /** Newest item timestamp already ingested for this scope. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sync_checkpoints_scope_idx").on(table.connectionId, table.scope, table.scopeKey),
  ]
)
