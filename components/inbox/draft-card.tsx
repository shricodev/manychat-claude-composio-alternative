"use client"

import { Sparkles } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { approveDraft, regenerateDraft, rejectDraft } from "@/app/actions/inbox"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { PendingDraft } from "@/lib/inbox/queries"
import { ACTION_TITLES } from "./labels"

/** A reply the assistant prepared. It is only sent if the owner approves it here. */
export function DraftCard({ draft, isDemo }: { draft: PendingDraft; isDemo: boolean }) {
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(draft.actions.map((action) => [action.id, action.text]))
  )
  const [hint, setHint] = useState("")
  const [showHint, setShowHint] = useState(false)
  const [busy, setBusy] = useState<"approve" | "reject" | "regenerate" | null>(null)
  const [, startTransition] = useTransition()

  function run(kind: NonNullable<typeof busy>, work: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    setBusy(kind)
    startTransition(async () => {
      const result = await work()
      setBusy(null)
      if (result.ok) toast.success(success)
      else toast.error(result.error ?? "That didn't work. Try again.")
    })
  }

  const edits = Object.fromEntries(
    draft.actions.filter((action) => texts[action.id]?.trim() && texts[action.id] !== action.text).map((action) => [action.id, texts[action.id]])
  )
  const empty = draft.actions.some((action) => !texts[action.id]?.trim())

  return (
    <section aria-label="Draft waiting for your approval" className="rounded-xl border border-primary/30 bg-primary/5 p-3">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Draft waiting for your approval</h3>
          <p className="text-xs text-muted-foreground">
            {draft.automationName ? `From "${draft.automationName}". ` : ""}
            {draft.summary}
            {draft.engine === "demo" ? " Written by the built-in demo responder, not Claude." : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 grid gap-3">
        {draft.actions.map((action) => (
          <div key={action.id} className="grid gap-1.5">
            <Label htmlFor={`draft-${action.id}`} className="text-xs">
              {ACTION_TITLES[action.type]}
              {action.dependent ? (
                <span className="font-normal text-muted-foreground">sent only after the message above is delivered</span>
              ) : null}
            </Label>
            <Textarea
              id={`draft-${action.id}`}
              value={texts[action.id] ?? ""}
              rows={2}
              maxLength={1200}
              onChange={(event) => setTexts((current) => ({ ...current, [action.id]: event.target.value }))}
              className="bg-background"
            />
          </div>
        ))}
      </div>
      {showHint ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            run("regenerate", () => regenerateDraft(draft.executionId, hint || null), "New draft ready")
          }}
        >
          <Input
            value={hint}
            onChange={(event) => setHint(event.target.value)}
            maxLength={300}
            placeholder="What should change? (optional)"
            aria-label="What should change in the new draft"
            className="bg-background"
            autoFocus
          />
          <Button type="submit" variant="outline" disabled={busy !== null}>
            {busy === "regenerate" ? "Rewriting…" : "Rewrite"}
          </Button>
        </form>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={busy !== null || empty}
          onClick={() =>
            run(
              "approve",
              () => approveDraft({ executionId: draft.executionId, edits: Object.keys(edits).length > 0 ? edits : undefined }),
              isDemo ? "Approved. Sent to the simulated account" : "Approved and sent"
            )
          }
        >
          {busy === "approve" ? "Sending…" : "Approve and send"}
        </Button>
        {showHint ? null : (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setShowHint(true)}>
            Regenerate
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy !== null}
          onClick={() => run("reject", () => rejectDraft(draft.executionId), "Draft discarded")}
        >
          {busy === "reject" ? "Discarding…" : "Discard"}
        </Button>
      </div>
    </section>
  )
}
