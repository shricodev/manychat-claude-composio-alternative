"use client"

import { Plus } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { saveResource } from "@/app/actions/knowledge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { MODE_DESCRIPTIONS, MODE_LABELS } from "@/lib/automations/describe"
import {
  BEHAVIOR_OPTIONS,
  behaviorOf,
  updateAction,
  withBehavior,
  withDeliveredResource,
  withResourceToggled,
  type Behavior,
} from "@/lib/automations/edit"
import type { AutomationDefinition, ExecutionMode } from "@/lib/automations/schema"
import { PostPicker } from "./post-picker"
import { PostThumb } from "./post-thumb"
import type { BuilderDraft, BuilderPost, BuilderResource } from "./types"

function Field({
  id,
  label,
  hint,
  children,
}: {
  id?: string
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-t px-4 py-4 first:border-t-0">
      <legend className="float-left mb-1 w-full text-sm font-medium">{title}</legend>
      {children}
    </fieldset>
  )
}

/** Adds an approved link without leaving the editor. The link is saved to Knowledge. */
export function AddLinkForm({
  defaultName,
  onAdded,
}: {
  defaultName?: string
  onAdded: (resource: BuilderResource) => void
}) {
  const [name, setName] = useState(defaultName ?? "")
  const [url, setUrl] = useState("")
  const [pending, startTransition] = useTransition()

  function add() {
    startTransition(async () => {
      const result = await saveResource({ id: null, name, url, description: "" })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      onAdded({ id: result.data.id, name: name.trim(), url: url.trim() })
      setName("")
      setUrl("")
    })
  }

  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
      <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name, e.g. Pricing guide" aria-label="Link name" />
      <Input
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        placeholder="https://"
        type="url"
        inputMode="url"
        aria-label="Link address"
      />
      <Button type="button" variant="outline" onClick={add} disabled={pending || !name.trim() || !url.trim()}>
        <Plus aria-hidden />
        {pending ? "Adding…" : "Add link"}
      </Button>
    </div>
  )
}

/** Keeps what was typed (including a trailing comma) while the definition only gets clean terms. */
function KeywordsInput({ initial, onChange }: { initial: string[]; onChange: (terms: string[]) => void }) {
  const [raw, setRaw] = useState(initial.join(", "))
  return (
    <Input
      id="keywords"
      value={raw}
      placeholder="e.g. LINK, TEMPLATE"
      onChange={(event) => {
        setRaw(event.target.value)
        const terms = event.target.value
          .split(",")
          .map((term) => term.trim().slice(0, 60))
          .filter((term) => term.length > 0)
        onChange([...new Set(terms)].slice(0, 20))
      }}
    />
  )
}

const PRIORITIES = [
  { value: "0", label: "Normal" },
  { value: "5", label: "Prefer this one" },
  { value: "10", label: "Always first" },
]

export function EditorFields({
  draft,
  posts,
  resources,
  onChange,
  onResourceAdded,
}: {
  draft: BuilderDraft
  posts: BuilderPost[]
  resources: BuilderResource[]
  onChange: (patch: Partial<BuilderDraft>) => void
  onResourceAdded: (resource: BuilderResource) => void
}) {
  const { definition } = draft
  const setDefinition = (next: AutomationDefinition) => onChange({ definition: next })
  const behavior = behaviorOf(definition)
  const privateReply = definition.actions.find((action) => action.type === "private_comment_reply")
  const publicReply = definition.actions.find((action) => action.type === "public_comment_reply")
  const dmReply = definition.actions.find((action) => action.type === "dm_reply")
  const handoff = definition.actions.find((action) => action.type === "handoff")
  const selectedPosts =
    definition.mediaScope.type === "selected"
      ? definition.mediaScope.mediaIds.map((id) => posts.find((post) => post.id === id)).filter((post) => post !== undefined)
      : []
  const noun = definition.trigger === "comment" ? "comment" : "message"

  return (
    <div className="rounded-xl border bg-card">
      {definition.trigger === "comment" ? (
        <Group title="Which posts">
          <RadioGroup
            value={definition.mediaScope.type}
            onValueChange={(value) => {
              if (value === "all") setDefinition({ ...definition, mediaScope: { type: "all" } })
              else if (posts[0]) setDefinition({ ...definition, mediaScope: { type: "selected", mediaIds: [posts[0].id] } })
            }}
            className="grid gap-2"
          >
            <label className="flex items-center gap-2 text-sm">
              <RadioGroupItem value="all" /> All posts and reels, including future ones
            </label>
            <label className="flex items-center gap-2 text-sm">
              <RadioGroupItem value="selected" disabled={posts.length === 0} /> Only the posts I choose
            </label>
          </RadioGroup>
          {definition.mediaScope.type === "selected" ? (
            <div className="grid gap-2">
              <ul className="grid gap-2">
                {selectedPosts.map((post) => (
                  <li key={post.id} className="flex items-center gap-3 rounded-lg border p-2">
                    <PostThumb src={post.thumbnailUrl} isReel={post.isReel} className="size-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-muted-foreground">{post.isReel ? "Reel" : "Post"}</span>
                      <span className="line-clamp-1 text-sm">{post.caption || "No caption"}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div>
                <PostPicker
                  posts={posts}
                  selected={definition.mediaScope.mediaIds}
                  onChange={(mediaIds) => setDefinition({ ...definition, mediaScope: { type: "selected", mediaIds } })}
                  triggerLabel="Change posts"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                This stays on the posts shown here. It never switches to a newer post by itself.
              </p>
            </div>
          ) : null}
        </Group>
      ) : null}

      <Group title="Who gets a reply">
        <Field id="intent" label={`Reply when the ${noun} is about`} hint="Described in your own words. The assistant matches meaning, not exact wording.">
          <Textarea
            id="intent"
            rows={2}
            maxLength={500}
            value={definition.intent}
            onChange={(event) => setDefinition({ ...definition, intent: event.target.value })}
          />
        </Field>
        <Field id="exclude" label="Never reply to">
          <Textarea
            id="exclude"
            rows={2}
            maxLength={500}
            value={definition.exclude ?? ""}
            placeholder="Optional, e.g. people who are only complimenting the post"
            onChange={(event) => setDefinition({ ...definition, exclude: event.target.value || null })}
          />
        </Field>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Field
            id="keywords"
            label="Required keywords"
            hint={`Optional. When set, the ${noun} must match before anything else is considered. Separate with commas.`}
          >
            <KeywordsInput
              initial={definition.keywords?.terms ?? []}
              onChange={(terms) =>
                setDefinition({
                  ...definition,
                  keywords: terms.length > 0 ? { terms, match: definition.keywords?.match ?? "contains" } : null,
                })
              }
            />
          </Field>
          {definition.keywords ? (
            <Field id="keyword-match" label="Match">
              <Select
                value={definition.keywords.match}
                onValueChange={(match) =>
                  setDefinition({ ...definition, keywords: { terms: definition.keywords!.terms, match: match as "exact" | "contains" } })
                }
              >
                <SelectTrigger id="keyword-match" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contains">Contains the keyword</SelectItem>
                  <SelectItem value="exact">Is exactly the keyword</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
      </Group>

      <Group title="What happens">
        <RadioGroup
          value={behavior}
          onValueChange={(value) => setDefinition(withBehavior(definition, value as Behavior))}
          className="grid gap-2"
        >
          {BEHAVIOR_OPTIONS[definition.trigger].map((option) => (
            <label key={option.value} className="flex items-start gap-2 text-sm">
              <RadioGroupItem value={option.value} className="mt-0.5" />
              <span>
                <span className="font-medium">{option.label}</span>
                <span className="block text-xs text-muted-foreground">{option.description}</span>
              </span>
            </label>
          ))}
        </RadioGroup>

        {privateReply ? (
          <>
            <Field id="delivered" label="Link to send privately" hint="The assistant never writes a link itself. It can only send one you approved.">
              <Select
                value={privateReply.resourceId ?? "none"}
                onValueChange={(value) => setDefinition(withDeliveredResource(definition, value === "none" ? null : value))}
              >
                <SelectTrigger id="delivered" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No link, just a message</SelectItem>
                  {resources.map((resource) => (
                    <SelectItem key={resource.id} value={resource.id}>
                      {resource.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field id="private-instructions" label="What the private message should say">
              <Textarea
                id="private-instructions"
                rows={2}
                maxLength={600}
                value={privateReply.instructions}
                onChange={(event) => setDefinition(updateAction(definition, "private_comment_reply", { instructions: event.target.value }))}
              />
            </Field>
          </>
        ) : null}

        {publicReply ? (
          <>
            <Field id="public-instructions" label="What the public reply should say">
              <Textarea
                id="public-instructions"
                rows={2}
                maxLength={600}
                value={publicReply.instructions}
                onChange={(event) => setDefinition(updateAction(definition, "public_comment_reply", { instructions: event.target.value }))}
              />
            </Field>
            {publicReply.requiresPrivateReply ? (
              <Field
                id="fallback"
                label="If the private message can't be sent, reply with"
                hint="Optional. Left empty, no public reply is published when the private message fails."
              >
                <Input
                  id="fallback"
                  maxLength={300}
                  value={publicReply.fallbackIfPrivateReplyFails ?? ""}
                  placeholder="e.g. I couldn't message you. Send me a DM and I'll share it!"
                  onChange={(event) =>
                    setDefinition(
                      updateAction(definition, "public_comment_reply", { fallbackIfPrivateReplyFails: event.target.value || null })
                    )
                  }
                />
              </Field>
            ) : null}
          </>
        ) : null}

        {dmReply ? (
          <Field id="dm-instructions" label="How to answer">
            <Textarea
              id="dm-instructions"
              rows={2}
              maxLength={600}
              value={dmReply.instructions}
              onChange={(event) => setDefinition(updateAction(definition, "dm_reply", { instructions: event.target.value }))}
            />
          </Field>
        ) : null}

        {handoff ? (
          <Field id="handoff-note" label="Note to yourself">
            <Input
              id="handoff-note"
              maxLength={300}
              value={handoff.note}
              onChange={(event) => setDefinition(updateAction(definition, "handoff", { note: event.target.value }))}
            />
          </Field>
        ) : null}
      </Group>

      {handoff ? null : (
        <Group title="Response style and knowledge">
          <Field id="reply-instructions" label="Extra guidance for replies" hint="Your brand voice from Knowledge always applies. Add anything specific to this automation.">
            <Textarea
              id="reply-instructions"
              rows={2}
              maxLength={1000}
              value={definition.replyInstructions}
              placeholder="Optional, e.g. keep it to one sentence"
              onChange={(event) => setDefinition({ ...definition, replyInstructions: event.target.value })}
            />
          </Field>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="use-knowledge" className="flex-col items-start gap-0.5">
              Use my business information
              <span className="text-xs font-normal text-muted-foreground">
                Lets replies draw on your business profile and FAQs.
              </span>
            </Label>
            <Switch
              id="use-knowledge"
              checked={definition.useKnowledge}
              onCheckedChange={(useKnowledge) => setDefinition({ ...definition, useKnowledge })}
            />
          </div>
          <div className="grid gap-2">
            <p className="text-sm font-medium">Links the assistant may share</p>
            {resources.length === 0 ? (
              <p className="text-xs text-muted-foreground">You haven&apos;t saved any links yet. Add one below.</p>
            ) : (
              <ul className="grid gap-1.5">
                {resources.map((resource) => (
                  <li key={resource.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={definition.resourceIds.includes(resource.id)}
                        onCheckedChange={(checked) => setDefinition(withResourceToggled(definition, resource.id, checked === true))}
                      />
                      <span className="min-w-0 truncate">
                        {resource.name} <span className="text-muted-foreground">· {resource.url}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <AddLinkForm onAdded={onResourceAdded} />
          </div>
        </Group>
      )}

      <Group title="Control">
        <RadioGroup
          value={draft.mode}
          onValueChange={(mode) => onChange({ mode: mode as ExecutionMode })}
          className="grid gap-2"
          aria-label="Approval mode"
        >
          {(["review", "auto"] as const).map((mode) => (
            <label key={mode} className="flex items-start gap-2 text-sm">
              <RadioGroupItem value={mode} className="mt-0.5" />
              <span>
                <span className="font-medium">{MODE_LABELS[mode]}</span>
                <span className="block text-xs text-muted-foreground">{MODE_DESCRIPTIONS[mode]}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="when-unsure" label="If the assistant is unsure">
            <Select
              value={definition.whenUnsure}
              onValueChange={(whenUnsure) => setDefinition({ ...definition, whenUnsure: whenUnsure as "review" | "ignore" })}
            >
              <SelectTrigger id="when-unsure" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="review">Ask me to review</SelectItem>
                <SelectItem value="ignore">Do nothing</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field id="priority" label="When several automations match">
            <Select
              value={String(PRIORITIES.some((entry) => entry.value === String(draft.priority)) ? draft.priority : draft.priority > 5 ? 10 : draft.priority > 0 ? 5 : 0)}
              onValueChange={(priority) => onChange({ priority: Number(priority) })}
            >
              <SelectTrigger id="priority" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          Hand-offs always win, and an automation for a specific post is chosen before one for all posts.
        </p>
      </Group>
    </div>
  )
}
