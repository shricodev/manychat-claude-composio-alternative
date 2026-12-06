"use client"

import { Sparkles } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { previewVoice, saveVoice } from "@/app/actions/knowledge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

export interface VoiceValues {
  tone: "friendly" | "casual" | "professional" | "enthusiastic" | "minimal"
  customInstructions: string
  exampleReplies: string[]
  emojiUsage: "none" | "sparingly" | "often"
  responseLength: "short" | "medium" | "detailed"
  language: string
  addressByName: boolean
}

export const TONE_OPTIONS = [
  { value: "friendly", label: "Friendly" },
  { value: "casual", label: "Casual" },
  { value: "professional", label: "Professional" },
  { value: "enthusiastic", label: "Enthusiastic" },
  { value: "minimal", label: "Minimal" },
] as const
export const EMOJI_OPTIONS = [
  { value: "none", label: "Never" },
  { value: "sparingly", label: "Sparingly" },
  { value: "often", label: "Often" },
] as const
export const LENGTH_OPTIONS = [
  { value: "short", label: "Short" },
  { value: "medium", label: "Medium" },
  { value: "detailed", label: "Detailed" },
] as const

export function Choice<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function VoiceForm({ initial }: { initial: VoiceValues }) {
  const [values, setValues] = useState(initial)
  const [examples, setExamples] = useState(initial.exampleReplies.join("\n"))
  const [question, setQuestion] = useState("Do you have a free template?")
  const [preview, setPreview] = useState<{ text: string; engine: string } | null>(null)
  const [saving, startSave] = useTransition()
  const [previewing, startPreview] = useTransition()
  const current: VoiceValues = {
    ...values,
    exampleReplies: examples
      .split("\n")
      .map((line) => line.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 5),
  }
  const set = <K extends keyof VoiceValues>(key: K, value: VoiceValues[K]) => setValues({ ...values, [key]: value })

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          startSave(async () => {
            const result = await saveVoice(current)
            if (result.ok) toast.success("Brand voice saved")
            else toast.error(result.error)
          })
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Choice id="voice-tone" label="Tone" value={values.tone} options={TONE_OPTIONS} onChange={(tone) => set("tone", tone)} />
          <Choice id="voice-emoji" label="Emoji" value={values.emojiUsage} options={EMOJI_OPTIONS} onChange={(emojiUsage) => set("emojiUsage", emojiUsage)} />
          <Choice id="voice-length" label="Reply length" value={values.responseLength} options={LENGTH_OPTIONS} onChange={(responseLength) => set("responseLength", responseLength)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="voice-language">Language</Label>
            <Input id="voice-language" maxLength={40} value={values.language} onChange={(event) => set("language", event.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2">
            <Label htmlFor="voice-name">Address people by name</Label>
            <Switch id="voice-name" checked={values.addressByName} onCheckedChange={(addressByName) => set("addressByName", addressByName)} />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="voice-instructions">Anything else about how you write</Label>
          <Textarea
            id="voice-instructions"
            rows={3}
            maxLength={1000}
            value={values.customInstructions}
            placeholder="e.g. Never use exclamation marks. Sign off with 'Maya'."
            onChange={(event) => set("customInstructions", event.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="voice-examples">Example replies</Label>
          <Textarea
            id="voice-examples"
            rows={4}
            value={examples}
            placeholder="One per line, up to five. Paste replies you've written yourself."
            onChange={(event) => setExamples(event.target.value)}
          />
        </div>
        <div>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save brand voice"}
          </Button>
        </div>
      </form>

      <section aria-labelledby="voice-preview" className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <h2 id="voice-preview" className="text-sm font-medium">
            Preview
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">See how a reply sounds with these settings, before saving. Nothing is sent.</p>
        </div>
        <form
          className="grid gap-3 p-4"
          onSubmit={(event) => {
            event.preventDefault()
            startPreview(async () => {
              const result = await previewVoice({ voice: current, question })
              if (result.ok) setPreview(result.data)
              else toast.error(result.error)
            })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="voice-question">Sample question</Label>
            <Input id="voice-question" maxLength={500} value={question} onChange={(event) => setQuestion(event.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={previewing || !question.trim()}>
            <Sparkles aria-hidden />
            {previewing ? "Writing…" : "Preview reply"}
          </Button>
        </form>
        <div aria-live="polite" className="border-t px-4 py-3 empty:hidden">
          {preview ? (
            <>
              <p className="rounded-lg bg-muted/60 p-3 text-sm whitespace-pre-wrap">{preview.text}</p>
              {preview.engine === "demo" ? (
                <p className="mt-2 text-xs text-muted-foreground">Written by the built-in demo responder, not Claude.</p>
              ) : null}
            </>
          ) : null}
        </div>
      </section>
    </div>
  )
}
