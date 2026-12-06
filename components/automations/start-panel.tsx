"use client"

import { ArrowRight, Bot, LifeBuoy, MessageCircleHeart, Send, Sparkles, Tag, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { EXAMPLE_INSTRUCTIONS } from "@/components/dashboard/quick-create"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import type { TemplateCard } from "./types"

const ICONS: Record<TemplateCard["icon"], LucideIcon> = {
  send: Send,
  "message-circle-heart": MessageCircleHeart,
  bot: Bot,
  tag: Tag,
  "life-buoy": LifeBuoy,
}

export function StartPanel({
  templates,
  templateHref,
  initialInstruction,
  error,
  pending,
  onDescribe,
}: {
  templates: TemplateCard[]
  templateHref: (key: string) => string
  initialInstruction: string
  error: string | null
  pending: boolean
  onDescribe: (instruction: string) => void
}) {
  const [instruction, setInstruction] = useState(initialInstruction)
  return (
    <div className="grid gap-8">
      <form
        className="rounded-xl border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (instruction.trim()) onDescribe(instruction.trim())
        }}
      >
        <label htmlFor="instruction" className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-primary" aria-hidden />
          Describe what you&apos;d like to automate
        </label>
        <Textarea
          id="instruction"
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder="Tell us what you'd like to automate..."
          rows={4}
          maxLength={1200}
          className="mt-3 resize-none"
          aria-describedby={error ? "instruction-error" : undefined}
          aria-invalid={error ? true : undefined}
        />
        {error ? (
          <p id="instruction-error" role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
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
          <Button type="submit" disabled={pending || !instruction.trim()}>
            {pending ? "Reading your instruction…" : "Build automation"}
            {pending ? null : <ArrowRight aria-hidden />}
          </Button>
        </div>
      </form>

      <section aria-labelledby="templates-heading">
        <h2 id="templates-heading" className="text-sm font-medium">
          Or start from a template
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => {
            const Icon = ICONS[template.icon]
            return (
              <li key={template.key}>
                <Link
                  href={templateHref(template.key)}
                  className="flex h-full flex-col rounded-xl border bg-card p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                  <span className="mt-3 text-sm font-medium">{template.name}</span>
                  <span className="mt-1 text-sm text-muted-foreground">{template.summary}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
