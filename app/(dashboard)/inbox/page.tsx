import { MessagesSquare } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ContextPanel } from "@/components/inbox/context-panel"
import { inboxHref } from "@/components/inbox/labels"
import { MarkRead } from "@/components/inbox/mark-all-read"
import { ThreadList } from "@/components/inbox/thread-list"
import { ThreadView } from "@/components/inbox/thread-view"
import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { getThread, inboxFilters, listThreads, type InboxFilter } from "@/lib/inbox/queries"
import { cn } from "@/lib/utils"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Inbox" }

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined)

async function InboxContent({ searchParams }: { searchParams: PageProps<"/inbox">["searchParams"] }) {
  const { db, workspace, connection, health, isDemo } = await loadShell()
  const params = await searchParams
  const requested = one(params.filter)
  const filter: InboxFilter = inboxFilters.includes(requested as InboxFilter) ? (requested as InboxFilter) : "all"
  const search = one(params.q)?.slice(0, 80) ?? ""
  const limit = Math.min(Math.max(Number(one(params.show)) || 30, 30), 150)
  const selectedKey = one(params.thread) ?? null

  const [list, thread] = await Promise.all([
    listThreads(db, workspace.id, { filter, search, limit }),
    selectedKey ? getThread(db, workspace.id, selectedKey, connection, new Date()) : null,
  ])
  const unread = thread ? (list.threads.find((entry) => entry.key === thread.key)?.unread ?? false) : false
  const connectionProblem = !connection
    ? "Connect Instagram to send replies."
    : health.operational
      ? null
      : `${health.label}. ${health.description}`

  return (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label="Conversations"
        className={cn("min-h-0 w-full flex-col border-r md:flex md:w-80 md:shrink-0", thread ? "hidden" : "flex")}
      >
        <ThreadList
          threads={list.threads}
          hasMore={list.hasMore}
          limit={limit}
          filter={filter}
          search={search}
          selected={thread?.key ?? null}
        />
      </aside>
      <section
        aria-label="Conversation"
        className={cn("min-h-0 min-w-0 flex-1 flex-col md:flex", thread ? "flex" : "hidden")}
      >
        {thread ? (
          <>
            {unread ? <MarkRead threadKey={thread.key} /> : null}
            <ThreadView
              thread={thread}
              backHref={inboxHref({ filter, q: search })}
              connectionProblem={connectionProblem}
              isDemo={isDemo}
            />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            {selectedKey ? (
              <EmptyState
                icon={MessagesSquare}
                className="border-0"
                title="That conversation isn't available"
                description="It may have been removed. Choose another one from the list."
                action={
                  <Button asChild variant="outline">
                    <Link href={inboxHref({ filter, q: search })}>Back to the inbox</Link>
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={MessagesSquare}
                className="border-0"
                title={connection ? "Select a conversation" : "Connect Instagram to start managing your comments and DMs."}
                description={
                  connection
                    ? "Choose a comment or DM on the left to read it, reply, or review what the assistant prepared."
                    : "Once your account is connected, comments and messages appear here."
                }
                action={
                  connection ? undefined : (
                    <Button asChild>
                      <Link href="/settings">Connect Instagram</Link>
                    </Button>
                  )
                }
              />
            )}
          </div>
        )}
      </section>
      {thread ? (
        <aside aria-label="Details" className="hidden min-h-0 w-80 shrink-0 overflow-y-auto border-l xl:block">
          <ContextPanel thread={thread} />
        </aside>
      ) : null}
    </div>
  )
}

function InboxSkeleton() {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="hidden w-80 shrink-0 flex-col gap-3 border-r p-3 md:flex">
        <Skeleton className="h-8 w-full" />
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-14 w-full" />
        ))}
      </div>
      <div className="flex-1 p-4">
        <Skeleton className="h-8 w-48" />
      </div>
    </div>
  )
}

export default function InboxPage({ searchParams }: PageProps<"/inbox">) {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <InboxContent searchParams={searchParams} />
    </Suspense>
  )
}
