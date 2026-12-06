import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { Database } from "@/db"
import { automations, comments, media } from "@/db/schema"
import type { MediaRow } from "@/db/types"

export interface PostAutomation {
  id: string
  name: string
  status: "draft" | "active" | "paused"
}

export interface PostListItem {
  post: MediaRow
  isReel: boolean
  /** Automations that name this post specifically. */
  automations: PostAutomation[]
  commentsSeen: number
  commentsHandled: number
  commentsNeedingAttention: number
  lastCommentAt: Date | null
}

export const POSTS_PAGE_SIZE = 24

export function isReel(post: Pick<MediaRow, "mediaProductType">): boolean {
  return post.mediaProductType === "REELS"
}

export async function listPosts(
  db: Database,
  workspaceId: string,
  limit = POSTS_PAGE_SIZE
): Promise<{ items: PostListItem[]; hasMore: boolean; allPostAutomations: PostAutomation[] }> {
  const rows = await db
    .select()
    .from(media)
    .where(eq(media.workspaceId, workspaceId))
    .orderBy(desc(media.publishedAt))
    .limit(limit + 1)
  const posts = rows.slice(0, limit)
  const stats = await db
    .select({
      mediaId: comments.mediaId,
      seen: sql<number>`count(*)::int`,
      handled: sql<number>`count(*) filter (where ${comments.handledBy} is not null)::int`,
      attention: sql<number>`count(*) filter (where ${comments.needsAttention})::int`,
      last: sql<string | null>`max(${comments.publishedAt})`,
    })
    .from(comments)
    .where(and(eq(comments.workspaceId, workspaceId), eq(comments.isOwn, false)))
    .groupBy(comments.mediaId)
  const statsBy = new Map(stats.map((row) => [row.mediaId, row]))
  const commentAutomations = await db
    .select()
    .from(automations)
    .where(
      and(eq(automations.workspaceId, workspaceId), eq(automations.triggerType, "comment"), isNull(automations.deletedAt))
    )
  const allPostAutomations: PostAutomation[] = []
  const byPost = new Map<string, PostAutomation[]>()
  for (const automation of commentAutomations) {
    const entry = { id: automation.id, name: automation.name, status: automation.status }
    const scope = automation.definition.mediaScope
    if (scope.type === "all") allPostAutomations.push(entry)
    else for (const id of scope.mediaIds) byPost.set(id, [...(byPost.get(id) ?? []), entry])
  }
  return {
    items: posts.map((post) => {
      const stat = statsBy.get(post.id)
      return {
        post,
        isReel: isReel(post),
        automations: byPost.get(post.id) ?? [],
        commentsSeen: stat?.seen ?? 0,
        commentsHandled: stat?.handled ?? 0,
        commentsNeedingAttention: stat?.attention ?? 0,
        lastCommentAt: stat?.last ? new Date(stat.last) : null,
      }
    }),
    hasMore: rows.length > limit,
    allPostAutomations,
  }
}

export interface PostOption {
  id: string
  caption: string | null
  thumbnailUrl: string | null
  isReel: boolean
  publishedAt: Date
}

/** Recent posts for pickers. Owners choose a post by looking at it, never by its id. */
export async function listPostOptions(db: Database, workspaceId: string, limit = 30): Promise<PostOption[]> {
  const rows = await db
    .select()
    .from(media)
    .where(eq(media.workspaceId, workspaceId))
    .orderBy(desc(media.publishedAt))
    .limit(limit)
  return rows.map((post) => ({
    id: post.id,
    caption: post.caption,
    thumbnailUrl: post.thumbnailUrl ?? post.mediaUrl,
    isReel: isReel(post),
    publishedAt: post.publishedAt,
  }))
}
