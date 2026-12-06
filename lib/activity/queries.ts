import { and, desc, eq, gte, inArray, isNull, lt, sql, type SQL } from "drizzle-orm"
import type { Database } from "@/db"
import {
  activity,
  automations,
  comments,
  conversations,
  drafts,
  executionActions,
  executions,
  incomingEvents,
  type ActivityKind,
  type ActivityStatus,
} from "@/db/schema"
import type { ActivityRow } from "@/db/types"

export const DATE_RANGES = { "24h": 1, "7d": 7, "30d": 30 } as const
export type DateRange = keyof typeof DATE_RANGES

export function parseDateRange(value: string | undefined): DateRange {
  return value === "24h" || value === "30d" ? value : "7d"
}

export function rangeStart(range: DateRange, now: Date): Date {
  return new Date(now.getTime() - DATE_RANGES[range] * 24 * 60 * 60 * 1000)
}

export interface OverviewMetrics {
  commentsProcessed: number
  publicReplies: number
  privateReplies: number
  dmsAnswered: number
  handoffs: number
  failedOrSkipped: number
  /** Not range-bound: what needs the owner right now. */
  needsAttention: number
  draftsAwaiting: number
  activeAutomations: number
}

const count = sql<number>`count(*)::int`

/** Every number here is counted from stored events and action outcomes; nothing is estimated. */
export async function overviewMetrics(db: Database, workspaceId: string, since: Date): Promise<OverviewMetrics> {
  const [commentsProcessed] = await db
    .select({ value: count })
    .from(incomingEvents)
    .where(
      and(
        eq(incomingEvents.workspaceId, workspaceId),
        eq(incomingEvents.kind, "comment"),
        inArray(incomingEvents.status, ["processed", "skipped"]),
        gte(incomingEvents.receivedAt, since)
      )
    )
  const sent = await db
    .select({ type: executionActions.type, value: count })
    .from(executionActions)
    .where(
      and(
        eq(executionActions.workspaceId, workspaceId),
        eq(executionActions.status, "completed"),
        gte(executionActions.executedAt, since)
      )
    )
    .groupBy(executionActions.type)
  const sentBy = new Map(sent.map((row) => [row.type, row.value]))
  const [troubled] = await db
    .select({ value: count })
    .from(executionActions)
    .where(
      and(
        eq(executionActions.workspaceId, workspaceId),
        inArray(executionActions.status, ["failed", "skipped", "uncertain"]),
        gte(executionActions.updatedAt, since)
      )
    )
  const [handoffs] = await db
    .select({ value: count })
    .from(executions)
    .where(and(eq(executions.workspaceId, workspaceId), eq(executions.outcome, "escalate"), gte(executions.createdAt, since)))
  const [attentionDms] = await db
    .select({ value: count })
    .from(conversations)
    .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, "needs_review")))
  const [attentionComments] = await db
    .select({ value: count })
    .from(comments)
    .where(and(eq(comments.workspaceId, workspaceId), eq(comments.needsAttention, true), eq(comments.isOwn, false)))
  const [draftsAwaiting] = await db
    .select({ value: count })
    .from(drafts)
    .where(and(eq(drafts.workspaceId, workspaceId), eq(drafts.status, "pending")))
  const [activeAutomations] = await db
    .select({ value: count })
    .from(automations)
    .where(and(eq(automations.workspaceId, workspaceId), eq(automations.status, "active"), isNull(automations.deletedAt)))

  return {
    commentsProcessed: commentsProcessed.value,
    publicReplies: sentBy.get("public_comment_reply") ?? 0,
    privateReplies: sentBy.get("private_comment_reply") ?? 0,
    dmsAnswered: sentBy.get("dm_reply") ?? 0,
    handoffs: handoffs.value,
    failedOrSkipped: troubled.value,
    needsAttention: attentionDms.value + attentionComments.value,
    draftsAwaiting: draftsAwaiting.value,
    activeAutomations: activeAutomations.value,
  }
}

export interface TrendPoint {
  /** ISO date (UTC) of the bucket. */
  date: string
  replies: number
  handoffs: number
}

/** Replies sent and hand-offs per day, with empty days filled in so the axis is continuous. */
export async function activityTrend(db: Database, workspaceId: string, days: number, now: Date): Promise<TrendPoint[]> {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)))
  const sentDay = sql<string>`to_char(${executionActions.executedAt} at time zone 'UTC', 'YYYY-MM-DD')`
  const sent = await db
    .select({ day: sentDay, value: count })
    .from(executionActions)
    .where(
      and(
        eq(executionActions.workspaceId, workspaceId),
        eq(executionActions.status, "completed"),
        gte(executionActions.executedAt, since)
      )
    )
    .groupBy(sentDay)
  const handoffDay = sql<string>`to_char(${executions.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`
  const escalated = await db
    .select({ day: handoffDay, value: count })
    .from(executions)
    .where(and(eq(executions.workspaceId, workspaceId), eq(executions.outcome, "escalate"), gte(executions.createdAt, since)))
    .groupBy(handoffDay)
  const replies = new Map(sent.map((row) => [row.day, row.value]))
  const handoffs = new Map(escalated.map((row) => [row.day, row.value]))
  const points: TrendPoint[] = []
  for (let offset = 0; offset < days; offset += 1) {
    const date = new Date(since.getTime() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    points.push({ date, replies: replies.get(date) ?? 0, handoffs: handoffs.get(date) ?? 0 })
  }
  return points
}

export const ACTIVITY_PAGE_SIZE = 30

export interface ActivityFilters {
  since?: Date
  automationId?: string
  actionType?: string
  status?: ActivityStatus
  kind?: ActivityKind
  /** Entries strictly older than this, for "load more". */
  before?: Date
}

export async function listActivity(
  db: Database,
  workspaceId: string,
  filters: ActivityFilters = {},
  limit = ACTIVITY_PAGE_SIZE
): Promise<{ items: ActivityRow[]; hasMore: boolean }> {
  const where: SQL[] = [eq(activity.workspaceId, workspaceId)]
  if (filters.since) where.push(gte(activity.createdAt, filters.since))
  if (filters.before) where.push(lt(activity.createdAt, filters.before))
  if (filters.automationId) where.push(eq(activity.automationId, filters.automationId))
  if (filters.status) where.push(eq(activity.status, filters.status))
  if (filters.kind) where.push(eq(activity.kind, filters.kind))
  if (filters.actionType) where.push(sql`${activity.actionType} = ${filters.actionType}`)
  const rows = await db
    .select()
    .from(activity)
    .where(and(...where))
    .orderBy(desc(activity.createdAt), desc(activity.id))
    .limit(limit + 1)
  return { items: rows.slice(0, limit), hasMore: rows.length > limit }
}
