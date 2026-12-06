import { AtSign, Inbox, MessageCircle, Search } from "lucide-react"
import Link from "next/link"
import { EmptyState } from "@/components/shared/empty-state"
import { RelativeTime } from "@/components/shared/relative-time"
import { StatusPill } from "@/components/shared/status-pill"
import { UserAvatar } from "@/components/shared/user-avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { inboxFilters, type InboxFilter, type ThreadSummary } from "@/lib/inbox/queries"
import { cn } from "@/lib/utils"
import { FILTER_LABELS, SUMMARY_STATE, attentionLabel, inboxHref } from "./labels"
import { MarkAllReadButton } from "./mark-all-read"

export function ThreadList({
  threads,
  hasMore,
  limit,
  filter,
  search,
  selected,
}: {
  threads: ThreadSummary[]
  hasMore: boolean
  limit: number
  filter: InboxFilter
  search: string
  selected: string | null
}) {
  const anyUnread = threads.some((thread) => thread.unread)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-sm font-semibold">Inbox</h1>
          {anyUnread ? <MarkAllReadButton /> : null}
        </div>
        <form action="/inbox" role="search" className="relative">
          {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            name="q"
            type="search"
            defaultValue={search}
            placeholder="Search people and messages"
            aria-label="Search the inbox"
            className="h-8 pl-8"
          />
        </form>
        <nav aria-label="Inbox filters" className="flex flex-wrap gap-1">
          {inboxFilters.map((entry) => (
            <Link
              key={entry}
              href={inboxHref({ filter: entry, q: search })}
              aria-current={entry === filter ? "page" : undefined}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                entry === filter && "bg-muted text-foreground"
              )}
            >
              {FILTER_LABELS[entry]}
            </Link>
          ))}
        </nav>
      </div>

      {threads.length === 0 ? (
        <div className="p-3">
          <EmptyState
            icon={Inbox}
            className="border-0"
            title={search ? "Nothing matches your search" : filter === "attention" ? "You're all caught up" : "Nothing here yet"}
            description={
              search
                ? "Try a different name or phrase."
                : filter === "attention"
                  ? "Conversations requiring your attention will appear here."
                  : "New comments and messages show up here as they're synced from Instagram."
            }
          />
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {threads.map((thread) => {
            const state = SUMMARY_STATE[thread.state]
            const Channel = thread.kind === "dm" ? MessageCircle : AtSign
            return (
              <li key={thread.key} className="border-b last:border-b-0">
                <Link
                  href={inboxHref({ filter, q: search, thread: thread.key })}
                  aria-current={thread.key === selected ? "true" : undefined}
                  className={cn(
                    "flex gap-3 px-3 py-2.5 outline-none hover:bg-muted/50 focus-visible:bg-muted/50",
                    thread.key === selected && "bg-muted"
                  )}
                >
                  <UserAvatar name={thread.username} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cn("min-w-0 truncate text-sm", thread.unread ? "font-semibold" : "font-medium")}>
                        {thread.username ? `@${thread.username}` : "Instagram user"}
                      </span>
                      {thread.unread ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-primary">
                          <span className="sr-only">Unread</span>
                        </span>
                      ) : null}
                      <RelativeTime date={thread.at} className="ml-auto shrink-0 text-xs text-muted-foreground" />
                    </span>
                    <span className={cn("line-clamp-1 text-sm", thread.unread ? "text-foreground" : "text-muted-foreground")}>
                      {thread.preview || "No text"}
                    </span>
                    <span className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Channel className="size-3" aria-hidden />
                        {thread.kind === "dm" ? "DM" : "Comment"}
                      </span>
                      {state ? (
                        <StatusPill tone={state.tone} className="font-normal text-muted-foreground">
                          {thread.state === "attention" ? attentionLabel(thread.attentionReason) : state.label}
                        </StatusPill>
                      ) : null}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
          {hasMore ? (
            <li className="p-3">
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href={`${inboxHref({ filter, q: search, thread: selected })}${filter !== "all" || search || selected ? "&" : "?"}show=${limit + 30}`} scroll={false}>
                  Show more
                </Link>
              </Button>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  )
}
