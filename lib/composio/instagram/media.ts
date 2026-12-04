import type { IgMedia, IgMediaType, Page, PageOptions } from "@/lib/instagram/types"
import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_TOOLS } from "../sessions"
import { parseToolData } from "./parse"
import { mediaPageSchema, nextCursor } from "./schemas"

const MEDIA_FIELDS =
  "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,comments_count,like_count"

const MEDIA_TYPES: ReadonlySet<string> = new Set(["IMAGE", "VIDEO", "CAROUSEL_ALBUM"])

export async function listInstagramMedia(
  executor: ComposioExecutor,
  options: PageOptions = {}
): Promise<Page<IgMedia>> {
  const tool = INSTAGRAM_TOOLS.getUserMedia
  const { data, logId } = await executor.execute(
    tool,
    {
      ig_user_id: "me",
      fields: MEDIA_FIELDS,
      limit: clamp(options.limit ?? 25, 1, 100),
      ...(options.after ? { after: options.after } : {}),
    },
    { write: false }
  )
  const page = parseToolData(mediaPageSchema, data, { tool, logId })
  return {
    items: page.data.map((item) => ({
      id: item.id,
      caption: item.caption ?? null,
      mediaType: (item.media_type && MEDIA_TYPES.has(item.media_type)
        ? item.media_type
        : "UNKNOWN") as IgMediaType,
      mediaProductType: item.media_product_type ?? null,
      mediaUrl: item.media_url ?? null,
      thumbnailUrl: item.thumbnail_url ?? null,
      permalink: item.permalink ?? null,
      timestamp: item.timestamp,
      commentsCount: item.comments_count ?? null,
      likeCount: item.like_count ?? null,
    })),
    nextCursor: nextCursor(page.paging),
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.trunc(value), min), max)
}
