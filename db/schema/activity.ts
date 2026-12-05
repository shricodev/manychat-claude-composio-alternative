import { index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core"
import type { ActionType } from "@/lib/automations/schema"
import { createdAt, workspaces } from "./core"

export type ActivityStatus =
  | "proposed"
  | "approved"
  | "completed"
  | "failed"
  | "skipped"
  | "needs_attention"
  | "uncertain"
  | "info"

export type ActivityKind = "comment" | "dm" | "system"

export interface ActivityDetail {
  originalText?: string | null
  intent?: string | null
  responseText?: string | null
  summary?: string | null
  failureExplanation?: string | null
  /** Sanitized identifiers a developer can use to trace the execution. */
  diagnostics?: Record<string, string | null>
  simulated?: boolean
}

/** One understandable line for everything the assistant did, tried, skipped or needs help with. */
export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").$type<ActivityStatus>().notNull(),
    kind: text("kind").$type<ActivityKind>().notNull(),
    actionType: text("action_type").$type<ActionType | "manual_reply" | "sync" | "connection">(),
    automationId: uuid("automation_id"),
    automationName: text("automation_name"),
    executionId: uuid("execution_id"),
    actionId: uuid("action_id"),
    contactUsername: text("contact_username"),
    detail: jsonb("detail").$type<ActivityDetail>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index("activity_workspace_idx").on(table.workspaceId, table.createdAt),
    index("activity_automation_idx").on(table.automationId, table.createdAt),
  ]
)

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [index("ai_usage_workspace_idx").on(table.workspaceId, table.createdAt)]
)
