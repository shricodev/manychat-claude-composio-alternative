"use client"

import { ArrowRight } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

export const EXAMPLE_INSTRUCTIONS = [
  "When someone asks for my free template on my latest reel, send them the link privately and reply to their comment.",
  "Answer DMs about pricing and shipping using my business information. Hand refunds and complaints to me.",
  "Reply to kind comments in a friendly, casual way. Skip one-word reactions.",
]

/** Starts the builder from a sentence. Nothing is created until the owner reviews the result. */
export function QuickCreate({ selectedPostId }: { selectedPostId?: string }) {
  const router = useRouter()
  const [instruction, setInstruction] = useState("")

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const text = instruction.trim()
    if (!text) return
    const params = new URLSearchParams({ instruction: text })
    if (selectedPostId) params.set("post", selectedPostId)
    router.push(`/automations/new?${params}`)
  }

  return (
    <form onSubmit={submit} className="rounded-xl border bg-card p-4">
      <label htmlFor="quick-create" className="text-sm font-medium">
        Create an automation
      </label>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Describe it the way you would to an assistant. You review everything before it goes live.
      </p>
      <Textarea
        id="quick-create"
        value={instruction}
        onChange={(event) => setInstruction(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
        }}
        placeholder="Tell us what you'd like to automate..."
        rows={3}
        maxLength={1200}
        className="mt-3 resize-none"
      />
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <ul className="flex min-w-0 flex-1 basis-full sm:basis-0 flex-col gap-1" aria-label="Example instructions">
          {EXAMPLE_INSTRUCTIONS.map((example) => (
            <li key={example}>
              <button
                type="button"
                onClick={() => setInstruction(example)}
                className="rounded-sm text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                &ldquo;{example}&rdquo;
              </button>
            </li>
          ))}
        </ul>
        <Button type="submit" disabled={!instruction.trim()}>
          Build automation
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  )
}
