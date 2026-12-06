import { ExternalLink, ImageIcon, Zap } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { PostThumb } from "@/components/automations/post-thumb"
import { EmptyState } from "@/components/shared/empty-state"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { RelativeTime } from "@/components/shared/relative-time"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { POSTS_PAGE_SIZE, listPosts, type PostListItem } from "@/lib/instagram/media-queries"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Posts & Reels" }

const TYPE_LABELS: Record<string, string> = { IMAGE: "Photo", VIDEO: "Video", CAROUSEL_ALBUM: "Carousel" }

function PostCard({ item, allPostCount }: { item: PostListItem; allPostCount: number }) {
  const { post } = item
  const kind = item.isReel ? "Reel" : (TYPE_LABELS[post.mediaType] ?? "Post")
  const comments = post.commentsCount ?? item.commentsSeen
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <PostThumb src={post.thumbnailUrl ?? post.mediaUrl} isReel={item.isReel} className="aspect-square size-auto w-full rounded-none" />
      <div className="flex flex-1 flex-col gap-3 p-3">
        <div>
          <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {kind} · {post.publishedAt.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}
            </span>
            {post.permalink ? (
              <a href={post.permalink} target="_blank" rel="noreferrer" aria-label="Open on Instagram" className="hover:text-foreground">
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            ) : null}
          </p>
          <p className="mt-1 line-clamp-2 text-sm">{post.caption || "No caption"}</p>
        </div>
        <dl className="grid gap-1 text-xs text-muted-foreground">
          <div className="flex justify-between gap-2">
            <dt>Comments</dt>
            <dd className="text-foreground tabular-nums">{comments}</dd>
          </div>
          {item.commentsSeen > 0 ? (
            <div className="flex justify-between gap-2">
              <dt>Handled here</dt>
              <dd className="text-foreground tabular-nums">
                {item.commentsHandled} of {item.commentsSeen}
              </dd>
            </div>
          ) : null}
          {item.commentsNeedingAttention > 0 ? (
            <div className="flex justify-between gap-2">
              <dt>Waiting on you</dt>
              <dd className="font-medium text-foreground tabular-nums">{item.commentsNeedingAttention}</dd>
            </div>
          ) : null}
          {item.lastCommentAt ? (
            <div className="flex justify-between gap-2">
              <dt>Latest comment</dt>
              <dd className="text-foreground">
                <RelativeTime date={item.lastCommentAt} />
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="text-xs">
          {item.automations.length > 0 ? (
            <ul className="grid gap-1">
              {item.automations.map((automation) => (
                <li key={automation.id} className="flex items-center gap-1.5">
                  <Zap className="size-3 shrink-0 text-primary" aria-hidden />
                  <Link href={`/automations/${automation.id}`} className="min-w-0 truncate font-medium hover:underline">
                    {automation.name}
                  </Link>
                  <span className="shrink-0 text-muted-foreground">
                    {automation.status === "active" ? "On" : automation.status === "paused" ? "Paused" : "Draft"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">
              {allPostCount > 0 ? "Covered by your all-post automations only." : "No automation for this post yet."}
            </p>
          )}
        </div>
        <Button asChild variant="outline" size="sm" className="mt-auto">
          <Link href={`/automations/new?post=${post.id}`}>Automate comments on this {item.isReel ? "reel" : "post"}</Link>
        </Button>
      </div>
    </li>
  )
}

async function Posts({ searchParams }: { searchParams: PageProps<"/posts">["searchParams"] }) {
  const { db, workspace, connection } = await loadShell()
  const params = await searchParams
  const requested = Number(typeof params.show === "string" ? params.show : "")
  const limit = Math.min(Math.max(requested || POSTS_PAGE_SIZE, POSTS_PAGE_SIZE), 120)
  const { items, hasMore, allPostAutomations } = await listPosts(db, workspace.id, limit)

  if (items.length === 0) {
    return connection ? (
      <EmptyState
        icon={ImageIcon}
        title="No posts yet"
        description="Posts and reels appear here after the next sync with Instagram. If you just connected, give it a minute."
      />
    ) : (
      <EmptyState
        icon={ImageIcon}
        title="Connect Instagram to see your posts"
        description="Your posts and reels show up here so you can attach automations to them."
        action={
          <Button asChild>
            <Link href="/settings">Connect Instagram</Link>
          </Button>
        }
      />
    )
  }
  const active = allPostAutomations.filter((automation) => automation.status === "active")
  return (
    <>
      {active.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Running on every post:{" "}
          {active.map((automation, index) => (
            <span key={automation.id}>
              {index > 0 ? ", " : ""}
              <Link href={`/automations/${automation.id}`} className="font-medium text-foreground hover:underline">
                {automation.name}
              </Link>
            </span>
          ))}
          . An automation for a specific post takes priority on that post.
        </p>
      ) : null}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((item) => (
          <PostCard key={item.post.id} item={item} allPostCount={active.length} />
        ))}
      </ul>
      {hasMore ? (
        <div className="flex justify-center">
          <Button asChild variant="outline">
            <Link href={`/posts?show=${limit + POSTS_PAGE_SIZE}`} scroll={false}>
              Show more
            </Link>
          </Button>
        </div>
      ) : null}
    </>
  )
}

export default function PostsPage({ searchParams }: PageProps<"/posts">) {
  return (
    <PageBody>
      <PageHeader title="Posts & Reels" description="Your recent Instagram posts, and the automations watching their comments." />
      <Suspense
        fallback={
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-80 w-full rounded-xl" />
            ))}
          </div>
        }
      >
        <Posts searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}
