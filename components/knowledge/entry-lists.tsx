"use client"

import { BookOpen, Link2, Pencil, Plus, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { deleteFaq, deleteResource, saveFaq, saveResource } from "@/app/actions/knowledge"
import { EmptyState } from "@/components/shared/empty-state"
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

interface FieldSpec {
  key: string
  label: string
  long?: boolean
  max: number
  placeholder?: string
  type?: string
}

type Values = Record<string, string>

function EntryDialog({
  open,
  onOpenChange,
  title,
  description,
  fields,
  initial,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  fields: FieldSpec[]
  initial: Values
  onSave: (values: Values) => Promise<{ ok: boolean; error?: string }>
}) {
  const [values, setValues] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            setError(null)
            startTransition(async () => {
              const result = await onSave(values)
              if (result.ok) {
                toast.success("Saved")
                onOpenChange(false)
              } else setError(result.error ?? "That couldn't be saved.")
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {fields.map((field) => (
            <div key={field.key} className="grid gap-1.5">
              <Label htmlFor={`entry-${field.key}`}>{field.label}</Label>
              {field.long ? (
                <Textarea
                  id={`entry-${field.key}`}
                  rows={4}
                  maxLength={field.max}
                  value={values[field.key] ?? ""}
                  placeholder={field.placeholder}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                />
              ) : (
                <Input
                  id={`entry-${field.key}`}
                  type={field.type}
                  maxLength={field.max}
                  value={values[field.key] ?? ""}
                  placeholder={field.placeholder}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                />
              )}
            </div>
          ))}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteButton({ label, description, onDelete }: { label: string; description: string; onDelete: () => Promise<{ ok: boolean; error?: string }> }) {
  const [pending, startTransition] = useTransition()
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${label}`} disabled={pending}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete &ldquo;{label}&rdquo;?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              startTransition(async () => {
                const result = await onDelete()
                if (result.ok) toast.success("Deleted")
                else toast.error(result.error ?? "That couldn't be deleted.")
              })
            }
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const FAQ_FIELDS: FieldSpec[] = [
  { key: "question", label: "Question", max: 300, placeholder: "Do you ship internationally?" },
  { key: "answer", label: "Answer", long: true, max: 1500, placeholder: "We currently ship to the US, Canada, and the UK." },
]

export interface FaqEntry {
  id: string
  question: string
  answer: string
}

export function FaqList({ faqs }: { faqs: FaqEntry[] }) {
  const [editing, setEditing] = useState<FaqEntry | "new" | null>(null)
  const add = (
    <Button onClick={() => setEditing("new")}>
      <Plus aria-hidden />
      Add a question
    </Button>
  )
  return (
    <div className="grid max-w-3xl gap-4">
      {faqs.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No questions yet"
          description="Teach ManyChat <> Composio about your business so it can answer questions accurately."
          action={add}
        />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">The assistant answers from these and never makes up an answer that isn&apos;t here.</p>
            {add}
          </div>
          <ul className="divide-y rounded-xl border bg-card">
            {faqs.map((faq) => (
              <li key={faq.id} className="flex items-start gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{faq.question}</p>
                  <p className="mt-0.5 text-sm whitespace-pre-wrap text-muted-foreground">{faq.answer}</p>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${faq.question}`} onClick={() => setEditing(faq)}>
                  <Pencil aria-hidden />
                </Button>
                <DeleteButton label={faq.question} description="The assistant will stop using this answer." onDelete={() => deleteFaq(faq.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
      {editing ? (
        <EntryDialog
          key={editing === "new" ? "new" : editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          title={editing === "new" ? "Add a question" : "Edit question"}
          description="Write the answer the way you'd like it given to a customer."
          fields={FAQ_FIELDS}
          initial={editing === "new" ? { question: "", answer: "" } : { question: editing.question, answer: editing.answer }}
          onSave={(values) => saveFaq({ id: editing === "new" ? null : editing.id, ...values })}
        />
      ) : null}
    </div>
  )
}

const RESOURCE_FIELDS: FieldSpec[] = [
  { key: "name", label: "Name", max: 80, placeholder: "Pricing guide" },
  { key: "url", label: "Link", max: 500, placeholder: "https://", type: "url" },
  { key: "description", label: "What it's for", max: 300, placeholder: "Optional. Helps the assistant know when to share it" },
]

export interface ResourceEntry {
  id: string
  name: string
  url: string
  description: string
}

export function ResourceList({ resources }: { resources: ResourceEntry[] }) {
  const [editing, setEditing] = useState<ResourceEntry | "new" | null>(null)
  const add = (
    <Button onClick={() => setEditing("new")}>
      <Plus aria-hidden />
      Add a link
    </Button>
  )
  return (
    <div className="grid max-w-3xl gap-4">
      {resources.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="No links yet"
          description="Save the links you're happy for the assistant to send, like a pricing page or a free download. It can't send any other link."
          action={add}
        />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">These are the only links the assistant is allowed to send.</p>
            {add}
          </div>
          <ul className="divide-y rounded-xl border bg-card">
            {resources.map((resource) => (
              <li key={resource.id} className="flex items-start gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{resource.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{resource.url}</p>
                  {resource.description ? <p className="mt-0.5 text-sm text-muted-foreground">{resource.description}</p> : null}
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${resource.name}`} onClick={() => setEditing(resource)}>
                  <Pencil aria-hidden />
                </Button>
                <DeleteButton
                  label={resource.name}
                  description="The assistant will no longer be able to send this link."
                  onDelete={() => deleteResource(resource.id)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {editing ? (
        <EntryDialog
          key={editing === "new" ? "new" : editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          title={editing === "new" ? "Add a link" : "Edit link"}
          description="Automations refer to this link by name, so you can change the address later in one place."
          fields={RESOURCE_FIELDS}
          initial={
            editing === "new"
              ? { name: "", url: "", description: "" }
              : { name: editing.name, url: editing.url, description: editing.description }
          }
          onSave={(values) => saveResource({ id: editing === "new" ? null : editing.id, ...values })}
        />
      ) : null}
    </div>
  )
}
