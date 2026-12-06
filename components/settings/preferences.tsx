"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { saveVoice } from "@/app/actions/knowledge"
import { saveWorkspaceSettings, setAutomationsPaused } from "@/app/actions/workspace"
import { Choice, EMOJI_OPTIONS, LENGTH_OPTIONS, TONE_OPTIONS, type VoiceValues } from "@/components/knowledge/voice-form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import type { WorkspaceSettings } from "@/lib/workspace/settings"

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <Label htmlFor={id} className="flex-col items-start gap-0.5">
        {label}
        <span className="text-xs font-normal text-muted-foreground">{description}</span>
      </Label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

const MODE_OPTIONS = [
  { value: "review", label: "Review first" },
  { value: "auto", label: "Automatic" },
] as const

type StyleValues = Pick<VoiceValues, "tone" | "language" | "responseLength" | "emojiUsage">

export function AiPreferences({
  settings,
  style,
  paused,
}: {
  settings: WorkspaceSettings
  style: StyleValues
  paused: boolean
}) {
  const [values, setValues] = useState(settings)
  const [voice, setVoice] = useState(style)
  const [isPaused, setPaused] = useState(paused)
  const [pending, startTransition] = useTransition()

  /** Switches save as soon as they change, and roll back if saving fails. */
  function toggle<K extends keyof WorkspaceSettings>(key: K, value: WorkspaceSettings[K]) {
    const previous = values[key]
    setValues((current) => ({ ...current, [key]: value }))
    startTransition(async () => {
      const result = await saveWorkspaceSettings({ [key]: value })
      if (!result.ok) {
        setValues((current) => ({ ...current, [key]: previous }))
        toast.error(result.error)
      }
    })
  }

  return (
    <div className="grid gap-4">
      <div className="divide-y">
        <ToggleRow
          id="pref-paused"
          label="Assistant is running"
          description="Turn off to pause every automation. Messages keep syncing and you can still reply yourself. Messages received while paused aren't answered later."
          checked={!isPaused}
          disabled={pending}
          onChange={(running) => {
            setPaused(!running)
            startTransition(async () => {
              const result = await setAutomationsPaused(!running)
              if (!result.ok) {
                setPaused(running)
                toast.error(result.error)
              } else toast.success(running ? "Automations resumed" : "All automations paused")
            })
          }}
        />
        <ToggleRow
          id="pref-escalate"
          label="Hand unanswerable questions to me"
          description="When your saved information doesn't cover a question, put it in your attention queue instead of asking the customer to clarify."
          checked={values.escalateUnknownQuestions}
          onChange={(checked) => toggle("escalateUnknownQuestions", checked)}
        />
        <ToggleRow
          id="pref-disclose"
          label="Tell people an assistant may reply"
          description="Adds a short note to the first automated message in a conversation."
          checked={values.discloseAutomation}
          onChange={(checked) => toggle("discloseAutomation", checked)}
        />
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          startTransition(async () => {
            const [a, b] = await Promise.all([saveWorkspaceSettings({ defaultMode: values.defaultMode }), saveVoice(voice)])
            if (a.ok && b.ok) toast.success("Preferences saved")
            else toast.error((!a.ok && a.error) || (!b.ok && b.error) || "That couldn't be saved.")
          })
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Choice
            id="pref-mode"
            label="New automations start in"
            value={values.defaultMode === "auto" ? "auto" : "review"}
            options={MODE_OPTIONS}
            onChange={(defaultMode) => setValues({ ...values, defaultMode })}
          />
          <Choice id="pref-tone" label="Tone" value={voice.tone} options={TONE_OPTIONS} onChange={(tone) => setVoice({ ...voice, tone })} />
          <Choice
            id="pref-length"
            label="Reply length"
            value={voice.responseLength}
            options={LENGTH_OPTIONS}
            onChange={(responseLength) => setVoice({ ...voice, responseLength })}
          />
          <Choice
            id="pref-emoji"
            label="Emoji"
            value={voice.emojiUsage}
            options={EMOJI_OPTIONS}
            onChange={(emojiUsage) => setVoice({ ...voice, emojiUsage })}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="pref-language">Language</Label>
            <Input id="pref-language" maxLength={40} value={voice.language} onChange={(event) => setVoice({ ...voice, language: event.target.value })} />
          </div>
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save preferences"}
          </Button>
        </div>
      </form>
    </div>
  )
}

export function AutomationLimits({ settings }: { settings: WorkspaceSettings }) {
  const [values, setValues] = useState(settings)
  const [limit, setLimit] = useState(String(settings.maxAutoRepliesPerHour))
  const [pending, startTransition] = useTransition()
  const parsedLimit = Number(limit)
  const validLimit = Number.isInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 500

  function toggle(key: "autoCommentReplies" | "commentToDm" | "autoDmReplies", value: boolean) {
    setValues((current) => ({ ...current, [key]: value }))
    startTransition(async () => {
      const result = await saveWorkspaceSettings({ [key]: value })
      if (!result.ok) {
        setValues((current) => ({ ...current, [key]: !value }))
        toast.error(result.error)
      }
    })
  }

  return (
    <div className="grid gap-2">
      <div className="divide-y">
        <ToggleRow
          id="limit-comments"
          label="Automatic comment replies"
          description="Allow automations to publish public replies without your approval."
          checked={values.autoCommentReplies}
          onChange={(checked) => toggle("autoCommentReplies", checked)}
        />
        <ToggleRow
          id="limit-private"
          label="Comment-to-DM"
          description="Allow automations to send a private message to someone who commented."
          checked={values.commentToDm}
          onChange={(checked) => toggle("commentToDm", checked)}
        />
        <ToggleRow
          id="limit-dms"
          label="Automatic DM replies"
          description="Allow automations to answer direct messages without your approval."
          checked={values.autoDmReplies}
          onChange={(checked) => toggle("autoDmReplies", checked)}
        />
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!validLimit) return
          startTransition(async () => {
            const result = await saveWorkspaceSettings({ maxAutoRepliesPerHour: parsedLimit })
            if (result.ok) toast.success("Limit saved")
            else toast.error(result.error)
          })
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="limit-hourly">Most automatic replies per hour</Label>
          <Input
            id="limit-hourly"
            type="number"
            min={1}
            max={500}
            inputMode="numeric"
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
            aria-invalid={!validLimit}
            aria-describedby="limit-hourly-hint"
            className="w-32"
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending || !validLimit || parsedLimit === settings.maxAutoRepliesPerHour}>
          Save limit
        </Button>
        <p id="limit-hourly-hint" className="basis-full text-xs text-muted-foreground">
          Between 1 and 500. Replies over the limit are not sent automatically. They show up in Activity and you can
          still reply yourself. Instagram&apos;s own limits always apply on top of this.
        </p>
      </form>
    </div>
  )
}
