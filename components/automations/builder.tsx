"use client"

import { AlertTriangle, ArrowLeft, Trash2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import {
  describeAutomation,
  removeAutomation,
  saveAutomation,
  setAutomationActive,
} from "@/app/actions/automations"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { withDeliveredResource, withResourceToggled } from "@/lib/automations/edit"
import { automationDefinitionSchema, type ExecutionMode, type MissingRequirement } from "@/lib/automations/schema"
import { AddLinkForm, EditorFields } from "./editor-fields"
import { PostPicker } from "./post-picker"
import { StartPanel } from "./start-panel"
import { SummaryCard } from "./summary-card"
import { TestPanel } from "./test-panel"
import type { BuilderDraft, BuilderPost, BuilderResource, TemplateCard } from "./types"

export interface BuilderProps {
  initial: BuilderDraft | null
  status: "draft" | "active" | "paused" | null
  /** Runs the plain-language builder once when the page opens. */
  startInstruction: string | null
  selectedPostId: string | null
  templates: TemplateCard[]
  posts: BuilderPost[]
  resources: BuilderResource[]
  /** Reasons this automation cannot be switched on yet, from the server. */
  activationNotices: string[]
  variant: "page" | "onboarding"
  /** Where to go after the automation is saved or switched on. */
  doneHref: string
  templateHrefBase: string
  /** The workspace's chosen starting mode for new automations. */
  defaultMode: ExecutionMode
}

function MissingPanel({
  missing,
  resources,
  posts,
  onResolveResource,
  onResolveMedia,
  onResourceAdded,
}: {
  missing: MissingRequirement[]
  resources: BuilderResource[]
  posts: BuilderPost[]
  onResolveResource: (key: string, resourceId: string) => void
  onResolveMedia: (key: string, mediaIds: string[] | null) => void
  onResourceAdded: (resource: BuilderResource, key: string) => void
}) {
  return (
    <Alert>
      <AlertTriangle aria-hidden />
      <AlertTitle>A few details are needed before this can be saved</AlertTitle>
      <AlertDescription>
        <ul className="mt-2 grid grid-cols-1 gap-4">
          {missing.map((requirement) => (
            <li key={requirement.key} className="grid grid-cols-1 gap-2">
              <p className="text-sm text-foreground">
                <span className="font-medium">{requirement.label}.</span> {requirement.question}
              </p>
              {requirement.kind === "resource" ? (
                <div className="grid gap-2">
                  {resources.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Label htmlFor={`pick-${requirement.key}`} className="text-xs font-normal text-muted-foreground">
                        Use a saved link
                      </Label>
                      <Select onValueChange={(value) => onResolveResource(requirement.key, value)}>
                        <SelectTrigger id={`pick-${requirement.key}`} className="w-56">
                          <SelectValue placeholder="Choose a link" />
                        </SelectTrigger>
                        <SelectContent>
                          {resources.map((resource) => (
                            <SelectItem key={resource.id} value={resource.id}>
                              {resource.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <span className="text-xs text-muted-foreground">or add a new one:</span>
                    </div>
                  ) : null}
                  <AddLinkForm
                    defaultName={requirement.label}
                    onAdded={(resource) => onResourceAdded(resource, requirement.key)}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <PostPicker
                    posts={posts}
                    selected={[]}
                    onChange={(ids) => onResolveMedia(requirement.key, ids)}
                    triggerLabel="Choose a post"
                  />
                  <Button type="button" variant="ghost" size="sm" onClick={() => onResolveMedia(requirement.key, null)}>
                    Apply to all posts instead
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

export function AutomationBuilder(props: BuilderProps) {
  const router = useRouter()
  const [draft, setDraft] = useState<BuilderDraft | null>(props.initial)
  const [status, setStatus] = useState(props.status)
  const [resources, setResources] = useState(props.resources)
  const [describeError, setDescribeError] = useState<string | null>(null)
  const [describing, startDescribe] = useTransition()
  const [saving, startSave] = useTransition()
  const [engineNote, setEngineNote] = useState(false)
  const started = useRef(false)

  function describe(instruction: string) {
    setDescribeError(null)
    startDescribe(async () => {
      const result = await describeAutomation({ instruction, selectedMediaId: props.selectedPostId })
      if (!result.ok) {
        setDescribeError(result.error)
        return
      }
      if (!result.data.understood) {
        setDescribeError(result.data.clarification)
        return
      }
      setEngineNote(result.data.engine === "demo")
      setDraft({
        id: null,
        name: result.data.name,
        description: result.data.description,
        instruction,
        templateKey: null,
        definition: result.data.definition,
        mode: props.defaultMode,
        priority: 0,
        missing: result.data.missing,
      })
    })
  }

  useEffect(() => {
    if (started.current || props.initial || !props.startInstruction) return
    started.current = true
    describe(props.startInstruction)
    // Runs once for the instruction the page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!draft) {
    if (describing && props.startInstruction) {
      return (
        <div className="grid gap-4" role="status" aria-live="polite">
          <p className="text-sm text-muted-foreground">Reading your instruction and drafting the automation…</p>
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      )
    }
    return (
      <StartPanel
        templates={props.templates}
        templateHref={(key) => `${props.templateHrefBase}${key}`}
        initialInstruction={props.startInstruction ?? ""}
        error={describeError}
        pending={describing}
        onDescribe={describe}
      />
    )
  }

  const current = draft
  const update = (patch: Partial<BuilderDraft>) => setDraft({ ...current, ...patch })
  const resolve = (key: string) => current.missing.filter((requirement) => requirement.key !== key)
  const validation = automationDefinitionSchema.safeParse(current.definition)
  const problem =
    current.missing.length > 0
      ? "Fill in the missing details above first."
      : !current.name.trim()
        ? "Give the automation a name."
        : !validation.success
          ? (validation.error.issues[0]?.message ?? "Some settings are incomplete.")
          : null

  function attachResource(resourceId: string, key: string) {
    const hasPrivateReply = current.definition.actions.some(
      (action) => action.type === "private_comment_reply" && action.resourceId === null
    )
    update({
      definition: hasPrivateReply
        ? withDeliveredResource(current.definition, resourceId)
        : withResourceToggled(current.definition, resourceId, true),
      missing: resolve(key),
    })
  }

  function persist(activate: boolean) {
    startSave(async () => {
      const saved = await saveAutomation({
        id: current.id,
        name: current.name,
        description: current.description,
        instruction: current.instruction,
        templateKey: current.templateKey,
        definition: current.definition,
        mode: current.mode,
        priority: current.priority,
      })
      if (!saved.ok) {
        toast.error(saved.error)
        return
      }
      const id = saved.data.id
      setDraft({ ...current, id })
      if (activate) {
        const activated = await setAutomationActive(id, true)
        if (!activated.ok) {
          toast.error(activated.error)
          if (!current.id) router.replace(`/automations/${id}`)
          return
        }
        setStatus("active")
        toast.success(
          current.mode === "review"
            ? "Automation is on. Replies will wait for your approval."
            : "Automation is on and replying automatically."
        )
      } else {
        toast.success(current.id ? "Changes saved" : "Saved as a draft")
      }
      if (props.variant === "onboarding" || !current.id) router.push(props.doneHref.replace(":id", id))
    })
  }

  function setActive(active: boolean) {
    if (!current.id) return
    const id = current.id
    startSave(async () => {
      const result = await setAutomationActive(id, active)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setStatus(active ? "active" : "paused")
      toast.success(active ? "Automation is on" : "Automation paused")
    })
  }

  function remove() {
    if (!current.id) return
    const id = current.id
    startSave(async () => {
      const result = await removeAutomation(id)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success("Automation deleted")
      router.push("/automations")
    })
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {props.variant === "page" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/automations">
              <ArrowLeft aria-hidden />
              Automations
            </Link>
          </Button>
          {current.id ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" disabled={saving}>
                  <Trash2 aria-hidden />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this automation?</AlertDialogTitle>
                  <AlertDialogDescription>
                    &ldquo;{current.name}&rdquo; will stop running and be removed. Its past activity stays in your
                    history.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep it</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={remove}>
                    Delete automation
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-1.5">
        <Label htmlFor="automation-name">Automation name</Label>
        <Input
          id="automation-name"
          value={current.name}
          maxLength={80}
          onChange={(event) => update({ name: event.target.value })}
          className="max-w-md"
        />
        {current.instruction ? (
          <p className="max-w-2xl text-xs text-muted-foreground">
            From your instruction: &ldquo;{current.instruction}&rdquo;
          </p>
        ) : null}
        {engineNote ? (
          <p className="text-xs text-muted-foreground">
            Drafted by the built-in demo builder, which only recognizes common phrasings. Add an Anthropic API key to
            use Claude.
          </p>
        ) : null}
      </div>

      {current.missing.length > 0 ? (
        <MissingPanel
          missing={current.missing}
          resources={resources}
          posts={props.posts}
          onResolveResource={(key, resourceId) => attachResource(resourceId, key)}
          onResourceAdded={(resource, key) => {
            setResources((existing) => [...existing, resource])
            attachResource(resource.id, key)
          }}
          onResolveMedia={(key, mediaIds) =>
            update({
              definition: {
                ...current.definition,
                mediaScope: mediaIds ? { type: "selected", mediaIds } : { type: "all" },
              },
              missing: resolve(key),
            })
          }
        />
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid grid-cols-1 gap-6">
          <SummaryCard draft={current} posts={props.posts} resources={resources} />
          <EditorFields
            key={current.id ?? "new"}
            draft={current}
            posts={props.posts}
            resources={resources}
            onChange={update}
            onResourceAdded={(resource) => {
              setResources((existing) => [...existing, resource])
              update({ definition: withResourceToggled(current.definition, resource.id, true) })
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:sticky lg:top-4">
          <TestPanel draft={current} disabledReason={validation.success ? null : "Finish the settings to run a test."} />
          {props.activationNotices.length > 0 && status !== "active" ? (
            <Alert>
              <AlertTriangle aria-hidden />
              <AlertTitle>Before you turn this on</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {props.activationNotices.map((notice) => (
                    <li key={notice}>{notice}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
      </div>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <p className="text-sm text-muted-foreground" role="status">
          {problem ??
            (status === "active"
              ? "This automation is on."
              : current.mode === "review"
                ? "Starts in review mode: nothing is sent without your approval."
                : "Automatic mode: replies are sent without waiting for you.")}
        </p>
        <div className="flex flex-wrap gap-2">
          {status === "active" ? (
            <>
              <Button variant="outline" onClick={() => setActive(false)} disabled={saving}>
                Pause
              </Button>
              <Button onClick={() => persist(false)} disabled={saving || problem !== null}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => persist(false)} disabled={saving || problem !== null}>
                {current.id ? "Save changes" : "Save as draft"}
              </Button>
              <Button onClick={() => persist(true)} disabled={saving || problem !== null}>
                {saving ? "Saving…" : "Save and turn on"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
