import { ArrowLeft, Info, Lock } from "lucide-react"
import Link from "next/link"
import { PostThumb } from "@/components/automations/post-thumb"
import { StatusPill } from "@/components/shared/status-pill"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import type { ThreadDetail, TimelineItem } from "@/lib/inbox/queries"
import { Bubble } from "./bubble"
import { Composer, type ComposerChannel } from "./composer"
import { ContextPanel } from "./context-panel"
import { DraftCard } from "./draft-card"
import { threadStatus } from "./labels"
import { ThreadActions } from "./thread-actions"

function channelsFor(thread: ThreadDetail, connectionProblem: string | null): ComposerChannel[] {
  if (thread.kind === "dm") {
    return [{ value: "dm", label: "Message", blocked: connectionProblem ?? (thread.canReply ? null : thread.replyBlockedReason) }]
  }
  return [
    { value: "public", label: "Public reply", blocked: connectionProblem },
    {
      value: "private",
      label: "Private message",
      blocked:
        connectionProblem ??
        (thread.privateReply.eligible
          ? null
          : (thread.privateReply.blockedReason ?? "A private message can't be sent for this comment.")),
    },
  ]
}

export function ThreadView({
  thread,
  backHref,
  connectionProblem,
  isDemo,
}: {
  thread: ThreadDetail
  backHref: string
  /** Set when Instagram can't be reached at all, which blocks every reply. */
  connectionProblem: string | null
  isDemo: boolean
}) {
  const status = threadStatus(thread)
  const name = thread.username ? `@${thread.username}` : "Instagram user"
  const original: TimelineItem | null =
    thread.kind === "comment"
      ? {
          id: thread.commentId,
          from: "customer",
          text: thread.text,
          hasAttachments: false,
          at: thread.publishedAt,
          delivery: "sent",
          failureReason: null,
        }
      : null
  const items = thread.kind === "dm" ? thread.timeline : [original!, ...thread.replies]
  const privateReply = thread.kind === "comment" ? thread.privateReply : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <Button asChild variant="ghost" size="icon-sm" className="md:hidden">
          <Link href={backHref} aria-label="Back to the inbox">
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium">{name}</h2>
          <StatusPill tone={status.tone} className="font-normal text-muted-foreground">
            {status.label}
          </StatusPill>
        </div>
        <ThreadActions
          threadKey={thread.key}
          canTakeOver={thread.kind === "dm" && thread.status !== "human_takeover"}
          canResume={thread.kind === "dm" && thread.status !== "ai_active"}
          canResolve={thread.kind === "dm" ? thread.status !== "resolved" : thread.needsAttention}
        />
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="xl:hidden" aria-label="Conversation details">
              <Info aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent className="overflow-y-auto p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Conversation details</SheetTitle>
              <SheetDescription>Status, context and messaging eligibility for this conversation.</SheetDescription>
            </SheetHeader>
            <ContextPanel thread={thread} />
          </SheetContent>
        </Sheet>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
          {thread.kind === "comment" && thread.post ? (
            <div className="flex items-center gap-3 rounded-lg border p-2.5">
              <PostThumb src={thread.post.thumbnailUrl} isReel={thread.post.isReel} className="size-10" />
              <p className="min-w-0 text-sm">
                <span className="block text-xs text-muted-foreground">
                  Comment on your {thread.post.isReel ? "reel" : "post"}
                </span>
                <span className="line-clamp-1">{thread.post.caption || "No caption"}</span>
              </p>
            </div>
          ) : null}
          <ol className="flex flex-col gap-4" aria-label={thread.kind === "dm" ? "Messages" : "Comment and public replies"}>
            {items.map((item) => (
              <Bubble key={item.id} item={item} customerName={name} />
            ))}
          </ol>
          {privateReply && privateReply.status !== "none" ? (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Lock className="mt-px size-3 shrink-0" aria-hidden />
              {privateReply.status === "sent"
                ? "A private message was sent for this comment. If they reply, the conversation appears under DMs."
                : privateReply.status === "failed"
                  ? `A private message could not be sent. ${privateReply.blockedReason ?? ""}`.trim()
                  : privateReply.status === "uncertain"
                    ? "A private message was attempted, but Instagram didn't confirm it was delivered."
                    : "A private message is being sent."}
            </p>
          ) : null}
          {thread.pending ? <DraftCard key={thread.pending.executionId} draft={thread.pending} isDemo={isDemo} /> : null}
        </div>
      </div>

      <Composer
        key={thread.key}
        threadKey={thread.key}
        channels={channelsFor(thread, connectionProblem)}
        takeoverNote={thread.kind === "dm" && thread.status !== "human_takeover"}
        isDemo={isDemo}
      />
    </div>
  )
}
