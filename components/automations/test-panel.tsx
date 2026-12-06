"use client"

import { FlaskConical, ShieldCheck } from "lucide-react"
import { useState, useTransition } from "react"
import { runAutomationTest } from "@/app/actions/automations"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { SandboxResult } from "@/lib/automations/sandbox"
import { humanizeIntent } from "@/lib/format"
import type { BuilderDraft } from "./types"

const SAMPLES = {
  comment: ["TEMPLATE", "Can you send me the link?", "Love this reel!", "The last one I downloaded didn't work."],
  dm: ["Is there a premium version?", "How much is it?", "I want a refund.", "Can I talk to a person?"],
}

const ACTION_LABELS = {
  private_comment_reply: "Private message to the commenter",
  public_comment_reply: "Public reply to the comment",
  dm_reply: "Reply in the conversation",
} as const

const OUTCOME_LABELS: Record<SandboxResult["outcome"], string> = {
  execute: "Would send automatically",
  review: "Would wait for your approval",
  escalate: "Would be handed to you",
  ignore: "No reply",
}

export function TestPanel({ draft, disabledReason }: { draft: BuilderDraft; disabledReason: string | null }) {
  const [sample, setSample] = useState("")
  const [result, setResult] = useState<SandboxResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const trigger = draft.definition.trigger

  function run(text: string) {
    setError(null)
    startTransition(async () => {
      const response = await runAutomationTest({
        automationId: draft.id,
        name: draft.name,
        definition: draft.definition,
        mode: draft.mode,
        sampleText: text,
      })
      if (response.ok) setResult(response.data)
      else {
        setResult(null)
        setError(response.error)
      }
    })
  }

  return (
    <section aria-labelledby="test-heading" className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 id="test-heading" className="flex items-center gap-2 text-sm font-medium">
          <FlaskConical className="size-4 text-muted-foreground" aria-hidden />
          Test it
        </h2>
        <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="mt-px size-3.5 shrink-0 text-success" aria-hidden />
          Tests are a dry run. Nothing here is ever sent to Instagram.
        </p>
      </div>
      <form
        className="grid gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (sample.trim()) run(sample)
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="test-sample">{trigger === "comment" ? "Sample comment" : "Sample message"}</Label>
          <Textarea
            id="test-sample"
            value={sample}
            onChange={(event) => setSample(event.target.value)}
            rows={2}
            maxLength={1000}
            placeholder={trigger === "comment" ? "Type a comment someone might leave" : "Type a message someone might send"}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SAMPLES[trigger].map((entry) => (
            <Button key={entry} type="button" variant="secondary" size="xs" onClick={() => setSample(entry)}>
              {entry}
            </Button>
          ))}
        </div>
        <Button type="submit" variant="outline" disabled={pending || !sample.trim() || disabledReason !== null}>
          {pending ? "Testing…" : "Run test"}
        </Button>
        {disabledReason ? <p className="text-xs text-muted-foreground">{disabledReason}</p> : null}
      </form>

      <div aria-live="polite" className="border-t px-4 py-3 text-sm empty:hidden">
        {error ? <p className="text-destructive">{error}</p> : null}
        {result && !error ? (
          <div className="grid gap-3">
            <div>
              <p className="font-medium">{OUTCOME_LABELS[result.outcome]}</p>
              <p className="mt-0.5 text-muted-foreground">{result.explanation}</p>
            </div>
            {result.intent ? (
              <p className="text-xs text-muted-foreground">
                Recognized as: <span className="text-foreground">{humanizeIntent(result.intent)}</span>
              </p>
            ) : null}
            {result.actions.map((action, index) => (
              <div key={`${action.type}-${index}`} className="rounded-lg bg-muted/60 p-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {ACTION_LABELS[action.type]}
                  {action.dependsOn !== null ? " · only after the private message is delivered" : ""}
                </p>
                {action.text ? <p className="mt-1 whitespace-pre-wrap break-words">{action.text}</p> : null}
              </div>
            ))}
            {result.notes.length > 0 ? (
              <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
            {result.engine === "demo" ? (
              <p className="text-xs text-muted-foreground">
                Generated by the built-in demo responder, not Claude. Add an Anthropic API key to use Claude.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
