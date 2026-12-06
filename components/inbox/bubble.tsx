import { AlertCircle, Paperclip, Sparkles } from "lucide-react"
import { FullDate } from "@/components/shared/relative-time"
import type { TimelineItem } from "@/lib/inbox/queries"
import { cn } from "@/lib/utils"

const SENDER: Record<TimelineItem["from"], string | null> = {
  customer: null,
  ai: "Assistant",
  owner: "You",
  owner_native: "You, from Instagram",
}

/** One message. Sender and delivery are always written out, never shown by colour alone. */
export function Bubble({ item, customerName }: { item: TimelineItem; customerName: string }) {
  const inbound = item.from === "customer"
  const failed = item.delivery === "failed"
  return (
    <li className={cn("flex flex-col gap-1", inbound ? "items-start" : "items-end")}>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {item.from === "ai" ? <Sparkles className="size-3 text-primary" aria-hidden /> : null}
        {SENDER[item.from] ?? customerName}
        <span aria-hidden>·</span>
        <FullDate date={item.at} />
      </span>
      <div
        className={cn(
          "max-w-[min(34rem,85%)] rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap",
          inbound && "rounded-tl-sm bg-muted",
          item.from === "ai" && "rounded-tr-sm border border-primary/25 bg-primary/8",
          (item.from === "owner" || item.from === "owner_native") && "rounded-tr-sm bg-primary text-primary-foreground",
          failed && "border border-destructive/50 bg-destructive/5 text-foreground",
          item.delivery === "uncertain" && "border border-dashed border-warning bg-transparent text-foreground"
        )}
      >
        {item.text || (item.hasAttachments ? null : <span className="italic opacity-70">No text</span>)}
        {item.hasAttachments ? (
          <span className="flex items-center gap-1 text-xs opacity-80">
            <Paperclip className="size-3" aria-hidden />
            Attachment (open Instagram to view)
          </span>
        ) : null}
      </div>
      {item.delivery !== "sent" ? (
        <span
          className={cn(
            "flex max-w-[min(34rem,85%)] items-start gap-1 text-xs",
            failed ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {failed ? <AlertCircle className="mt-px size-3 shrink-0" aria-hidden /> : null}
          {item.delivery === "pending"
            ? "Sending…"
            : failed
              ? `Not sent. ${item.failureReason ?? ""}`.trim()
              : `Delivery unconfirmed. ${item.failureReason ?? "Check Instagram before sending this again."}`}
        </span>
      ) : null}
    </li>
  )
}
