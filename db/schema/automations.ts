import {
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
import type {
  ActionType,
  AutomationDefinition,
  ExecutionMode,
  TriggerType,
} from "@/lib/automations/schema"
import { createdAt, updatedAt, workspaces } from "./core"
import { comments, conversations, instagramConnections, messages } from "./instagram"

export type AutomationStatus = "draft" | "active" | "paused"

export const automations = pgTable(
  "automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** The owner's original natural-language instruction, when the automation was described. */
    instruction: text("instruction"),
    templateKey: text("template_key"),
    triggerType: text("trigger_type").$type<TriggerType>().notNull(),
    definition: jsonb("definition").$type<AutomationDefinition>().notNull(),
    mode: text("mode").$type<ExecutionMode>().notNull().default("review"),
    priority: integer("priority").notNull().default(0),
    status: text("status").$type<AutomationStatus>().notNull().default("draft"),
    /** Interactions older than this are never matched, so activation never replays history. */
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("automations_active_idx").on(table.workspaceId, table.status, table.triggerType),
  ]
)

/** Snapshot of every published configuration so old executions stay explainable. */
export const automationVersions = pgTable(
  "automation_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    mode: text("mode").$type<ExecutionMode>().notNull(),
    definition: jsonb("definition").$type<AutomationDefinition>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("automation_versions_idx").on(table.automationId, table.version)]
)

export type EventKind = "comment" | "message" | "outgoing_message" | "connection_status"
export type EventSource = "sync" | "webhook" | "simulation"
export type EventStatus = "pending" | "processing" | "processed" | "skipped" | "failed"

export const incomingEvents = pgTable(
  "incoming_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    kind: text("kind").$type<EventKind>().notNull(),
    source: text("source").$type<EventSource>().notNull(),
    /** Instagram id of the comment or message. Unique per connection and kind, so replays collapse. */
    externalId: text("external_id").notNull(),
    commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    status: text("status").$type<EventStatus>().notNull().default("pending"),
    skipReason: text("skip_reason"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("events_external_idx").on(table.connectionId, table.kind, table.externalId),
    index("events_pending_idx").on(table.status, table.receivedAt),
    index("events_workspace_idx").on(table.workspaceId, table.receivedAt),
  ]
)

export type ExecutionOutcome = "execute" | "review" | "escalate" | "ignore"
export type ExecutionStatus =
  | "pending"
  | "awaiting_approval"
  | "processing"
  | "completed"
  | "partial"
  | "failed"
  | "skipped"
  | "cancelled"
  | "uncertain"

export interface StoredDecision {
  intent: string
  category: string
  summary: string
  /** Rules the application applied on top of the model's proposal. */
  policyNotes: string[]
  /** How the reply was produced: Claude, or the labelled deterministic demo engine. */
  engine: "claude" | "demo"
}

export const executions = pgTable(
  "executions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => incomingEvents.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").references(() => automations.id, { onDelete: "set null" }),
    automationVersion: integer("automation_version"),
    mode: text("mode").$type<ExecutionMode>().notNull(),
    outcome: text("outcome").$type<ExecutionOutcome>().notNull(),
    status: text("status").$type<ExecutionStatus>().notNull().default("pending"),
    decision: jsonb("decision").$type<StoredDecision>().notNull(),
    createdAt: createdAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    // One execution per event: a retried or duplicated job can never produce a second decision.
    uniqueIndex("executions_event_idx").on(table.eventId),
    index("executions_workspace_idx").on(table.workspaceId, table.createdAt),
    index("executions_automation_idx").on(table.automationId, table.createdAt),
  ]
)

export type ActionStatus =
  | "pending"
  | "awaiting_approval"
  | "processing"
  | "completed"
  | "failed"
  | "skipped"
  | "retrying"
  | "cancelled"
  | "uncertain"

export interface ActionTarget {
  /** Instagram comment id for comment actions. */
  commentExternalId?: string
  /** Top-level comment a public reply is posted under (Instagram only threads one level deep). */
  replyToExternalId?: string
  /** Instagram-scoped user id for DM replies. Bound by the server, never by the model. */
  recipientExternalId?: string
  conversationId?: string
  commentId?: string
}

export const executionActions = pgTable(
  "execution_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => instagramConnections.id, { onDelete: "cascade" }),
    executionId: uuid("execution_id")
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    type: text("type").$type<ActionType>().notNull(),
    /** Exact text that will be (or was) sent, with any approved link already inserted. */
    text: text("text").notNull().default(""),
    /** Truthful replacement text used only if the action this one depends on fails. */
    fallbackText: text("fallback_text"),
    resourceId: uuid("resource_id"),
    target: jsonb("target").$type<ActionTarget>().notNull(),
    dependsOnActionId: uuid("depends_on_action_id"),
    status: text("status").$type<ActionStatus>().notNull().default("pending"),
    /**
     * connection + interaction + action type. The automation id is deliberately left out so two
     * overlapping automations can never both act on the same comment or message.
     */
    idempotencyKey: text("idempotency_key").notNull(),
    externalId: text("external_id"),
    composioLogId: text("composio_log_id"),
    errorCategory: text("error_category"),
    errorMessage: text("error_message"),
    attempts: integer("attempts").notNull().default(0),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("actions_idempotency_idx").on(table.idempotencyKey),
    index("actions_execution_idx").on(table.executionId, table.sequence),
    index("actions_status_idx").on(table.workspaceId, table.status),
    index("actions_external_idx")
      .on(table.connectionId, table.externalId)
      .where(sql`${table.externalId} is not null`),
    index("actions_rate_idx").on(table.connectionId, table.executedAt),
  ]
)

export type DraftStatus = "pending" | "approved" | "rejected" | "superseded"

export const drafts = pgTable(
  "drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actionId: uuid("action_id")
      .notNull()
      .references(() => executionActions.id, { onDelete: "cascade" }),
    executionId: uuid("execution_id")
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    /** What the assistant originally proposed. */
    generatedText: text("generated_text").notNull(),
    /** What the owner changed it to, if they edited it before approving. */
    editedText: text("edited_text"),
    status: text("status").$type<DraftStatus>().notNull().default("pending"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("drafts_action_idx").on(table.actionId),
    index("drafts_pending_idx").on(table.workspaceId, table.status),
  ]
)
