import type * as schema from "./schema"

export type UserRow = typeof schema.users.$inferSelect
export type WorkspaceRow = typeof schema.workspaces.$inferSelect
export type ConnectionRow = typeof schema.instagramConnections.$inferSelect
export type MediaRow = typeof schema.media.$inferSelect
export type ContactRow = typeof schema.contacts.$inferSelect
export type ConversationRow = typeof schema.conversations.$inferSelect
export type MessageRow = typeof schema.messages.$inferSelect
export type CommentRow = typeof schema.comments.$inferSelect
export type AutomationRow = typeof schema.automations.$inferSelect
export type EventRow = typeof schema.incomingEvents.$inferSelect
export type ExecutionRow = typeof schema.executions.$inferSelect
export type ActionRow = typeof schema.executionActions.$inferSelect
export type DraftRow = typeof schema.drafts.$inferSelect
export type ActivityRow = typeof schema.activity.$inferSelect
