"use client"

import { Send, Sparkles } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { sendReply, suggestReply } from "@/app/actions/inbox"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { ReplyChannel } from "@/lib/inbox/operations"

export interface ComposerChannel {
  value: ReplyChannel
  label: string
  /** Why this channel can't be used right now; null when it can. */
  blocked: string | null
}

export function Composer({
  threadKey,
  channels,
  takeoverNote,
  isDemo,
}: {
  threadKey: string
  channels: ComposerChannel[]
  /** Shown when sending a reply also stops the assistant for this conversation. */
  takeoverNote: boolean
  isDemo: boolean
}) {
  const firstOpen = channels.find((entry) => entry.blocked === null) ?? channels[0]
  const [channel, setChannel] = useState(firstOpen.value)
  const [text, setText] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const [sending, startSend] = useTransition()
  const [suggesting, startSuggest] = useTransition()
  const active = channels.find((entry) => entry.value === channel) ?? firstOpen
  const limit = channel === "public" ? 300 : 1000

  function send() {
    startSend(async () => {
      const result = await sendReply({ threadKey, text, channel })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setText("")
      setNote(null)
      toast.success(isDemo ? "Sent to the simulated account" : "Reply sent")
    })
  }

  function suggest() {
    startSuggest(async () => {
      const result = await suggestReply(threadKey, null)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setText(result.data.text)
      setNote(
        [
          result.data.needsOwner ? "The assistant isn't sure about this one. Check the facts before sending." : null,
          result.data.engine === "demo" ? "Suggested by the built-in demo responder, not Claude." : null,
        ]
          .filter(Boolean)
          .join(" ") || null
      )
    })
  }

  return (
    <form
      className="border-t bg-background p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim() && !active.blocked) send()
      }}
    >
      {active.blocked ? (
        <p role="status" className="mb-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          {active.blocked}
        </p>
      ) : null}
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && text.trim() && !active.blocked) {
            event.preventDefault()
            send()
          }
        }}
        rows={2}
        maxLength={limit}
        disabled={active.blocked !== null}
        placeholder={channel === "public" ? "Write a public reply" : "Write a message"}
        aria-label={channel === "public" ? "Public reply" : "Message"}
        className="max-h-40 resize-none"
      />
      {note ? <p className="mt-1.5 text-xs text-muted-foreground">{note}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {channels.length > 1 ? (
          <Select value={channel} onValueChange={(value) => setChannel(value as ReplyChannel)}>
            <SelectTrigger size="sm" aria-label="Where to send the reply" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {channels.map((entry) => (
                <SelectItem key={entry.value} value={entry.value}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={suggest} disabled={suggesting || sending}>
          <Sparkles aria-hidden />
          {suggesting ? "Thinking…" : "Suggest a reply"}
        </Button>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums" aria-hidden>
          {text.length > limit * 0.8 ? `${text.length}/${limit}` : ""}
        </span>
        <Button type="submit" size="sm" disabled={sending || !text.trim() || active.blocked !== null}>
          <Send aria-hidden />
          {sending ? "Sending…" : "Send"}
        </Button>
      </div>
      {takeoverNote ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Sending a reply takes over this conversation. The assistant stays quiet until you hand it back.
        </p>
      ) : null}
    </form>
  )
}
