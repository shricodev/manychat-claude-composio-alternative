import { ExternalLink } from "lucide-react"
import Link from "next/link"
import { PostThumb } from "@/components/automations/post-thumb"
import { FullDate, TimeRemaining } from "@/components/shared/relative-time"
import { StatusPill } from "@/components/shared/status-pill"
import { UserAvatar } from "@/components/shared/user-avatar"
import { humanizeIntent } from "@/lib/format"
import type { ThreadDetail } from "@/lib/inbox/queries"
import { threadStatus } from "./labels"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1.5 border-b px-4 py-3 last:border-b-0">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="text-sm">{children}</div>
    </section>
  )
}

function Eligibility({ thread }: { thread: ThreadDetail }) {
  if (thread.kind === "dm") {
    return thread.window.open && thread.window.expiresAt ? (
      <p>
        You can reply for another <TimeRemaining date={thread.window.expiresAt} />.{" "}
        <span className="text-muted-foreground">Instagram allows replies for 24 hours after their last message.</span>
      </p>
    ) : thread.lastInboundAt === null ? (
      <p>
        Waiting for their reply.{" "}
        <span className="text-muted-foreground">
          After a private message, Instagram only allows more messages once the person writes back.
        </span>
      </p>
    ) : (
      <p>
        Replies are closed.{" "}
        <span className="text-muted-foreground">
          Instagram only allows replies within 24 hours of their last message. You can reply again once they write back.
        </span>
      </p>
    )
  }
  const { privateReply } = thread
  if (privateReply.status === "sent") return <p>A private message was already sent for this comment. Instagram allows one.</p>
  if (privateReply.eligible) {
    return (
      <p>
        One private message can be sent for another <TimeRemaining date={privateReply.expiresAt} />.
      </p>
    )
  }
  return <p>{privateReply.blockedReason ?? "A private message can't be sent for this comment."}</p>
}

export function ContextPanel({ thread }: { thread: ThreadDetail }) {
  const status = threadStatus(thread)
  const post = thread.kind === "comment" ? thread.post : null
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <UserAvatar name={thread.username} className="size-10" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{thread.username ? `@${thread.username}` : "Instagram user"}</p>
          <p className="text-xs text-muted-foreground">{thread.kind === "dm" ? "Direct message" : "Comment"}</p>
        </div>
      </div>
      <Section title="Status">
        <StatusPill tone={status.tone} className="text-sm">
          {status.label}
        </StatusPill>
        {status.description ? <p className="mt-1 text-xs text-muted-foreground">{status.description}</p> : null}
        {thread.optedOut ? (
          <p className="mt-1 text-xs text-muted-foreground">
            This person asked not to be contacted, so the assistant won&apos;t message them.
          </p>
        ) : null}
      </Section>
      {post ? (
        <Section title={post.isReel ? "Reel" : "Post"}>
          <div className="flex items-start gap-3">
            <PostThumb src={post.thumbnailUrl} isReel={post.isReel} />
            <div className="min-w-0">
              <p className="line-clamp-3 text-sm">{post.caption || "No caption"}</p>
              {post.permalink ? (
                <a
                  href={post.permalink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline"
                >
                  Open on Instagram <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : null}
            </div>
          </div>
        </Section>
      ) : null}
      {thread.insight.intent || thread.insight.summary ? (
        <Section title="What the assistant understood">
          {thread.insight.intent ? <p>{humanizeIntent(thread.insight.intent)}</p> : null}
          {thread.insight.summary ? <p className="text-muted-foreground">{thread.insight.summary}</p> : null}
        </Section>
      ) : null}
      <Section title="Matching automation">
        {thread.insight.automationName ?? <span className="text-muted-foreground">None matched</span>}
      </Section>
      {thread.lastInboundText && thread.lastInboundAt ? (
        <Section title="Last message from them">
          <p className="line-clamp-3">{thread.lastInboundText}</p>
          <FullDate date={thread.lastInboundAt} className="text-xs text-muted-foreground" />
        </Section>
      ) : null}
      <Section title={thread.kind === "dm" ? "Messaging window" : "Private message"}>
        <Eligibility thread={thread} />
      </Section>
      <Section title="Relevant knowledge">
        {thread.knowledge.length === 0 ? (
          <p className="text-muted-foreground">
            Nothing saved matches this yet.{" "}
            <Link href="/knowledge" className="underline underline-offset-4">
              Add an answer
            </Link>
          </p>
        ) : (
          <ul className="grid gap-2">
            {thread.knowledge.map((entry) => (
              <li key={entry.question}>
                <p className="font-medium">{entry.question}</p>
                <p className="line-clamp-3 text-muted-foreground">{entry.answer}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
