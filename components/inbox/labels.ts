import type { Tone } from "@/components/shared/status-pill"
import type { DmThread, InboxFilter, ThreadDetail, ThreadSummary } from "@/lib/inbox/queries"

export const FILTER_LABELS: Record<InboxFilter, string> = {
  all: "All",
  dms: "DMs",
  comments: "Comments",
  attention: "Needs attention",
  unread: "Unread",
  ai: "AI handled",
}

export function inboxHref(params: { filter?: string; q?: string; thread?: string | null }): string {
  const query = new URLSearchParams()
  if (params.filter && params.filter !== "all") query.set("filter", params.filter)
  if (params.q) query.set("q", params.q)
  if (params.thread) query.set("thread", params.thread)
  const text = query.toString()
  return text ? `/inbox?${text}` : "/inbox"
}

const ATTENTION: Record<string, string> = {
  draft: "Draft waiting for approval",
  escalated: "Needs your attention",
  uncertain: "Delivery unconfirmed",
  failed: "A reply failed",
}

export function attentionLabel(reason: string | null): string {
  return (reason && ATTENTION[reason]) || "Needs your attention"
}

export const SUMMARY_STATE: Record<ThreadSummary["state"], { label: string; tone: Tone } | null> = {
  ai: { label: "Assistant", tone: "accent" },
  human: { label: "You", tone: "neutral" },
  attention: { label: "Needs attention", tone: "warning" },
  resolved: { label: "Resolved", tone: "ok" },
  none: null,
}

export function dmStatus(thread: DmThread): { label: string; tone: Tone; description: string } {
  if (thread.status === "human_takeover") {
    return thread.statusReason === "native"
      ? {
          label: "You're replying from Instagram",
          tone: "neutral",
          description: "You replied from Instagram, so the assistant stepped back. It stays quiet until you hand the conversation back.",
        }
      : {
          label: "You've taken over",
          tone: "neutral",
          description: "The assistant won't reply here until you hand the conversation back.",
        }
  }
  if (thread.status === "needs_review") {
    return {
      label: attentionLabel(thread.statusReason),
      tone: "warning",
      description:
        thread.statusReason === "draft"
          ? "The assistant prepared a reply and is waiting for you to approve it."
          : "The assistant has stopped replying here until you've had a look.",
    }
  }
  if (thread.status === "resolved") {
    return { label: "Resolved", tone: "ok", description: "A new message from this person reopens the conversation." }
  }
  return { label: "Assistant is handling this", tone: "accent", description: "Replies follow your automations." }
}

export function threadStatus(thread: ThreadDetail): { label: string; tone: Tone; description: string } {
  if (thread.kind === "dm") return dmStatus(thread)
  if (thread.needsAttention) {
    return { label: attentionLabel(thread.attentionReason), tone: "warning", description: "This comment is waiting on you." }
  }
  if (thread.handledBy === "ai") return { label: "Handled by the assistant", tone: "accent", description: "" }
  if (thread.handledBy === "human") return { label: "Handled by you", tone: "neutral", description: "" }
  return { label: "No reply yet", tone: "neutral", description: "" }
}

export const ACTION_TITLES = {
  private_comment_reply: "Private message",
  public_comment_reply: "Public reply",
  dm_reply: "Reply",
} as const
