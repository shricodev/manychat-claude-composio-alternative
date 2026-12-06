"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { saveProfile } from "@/app/actions/knowledge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export interface ProfileValues {
  name: string
  description: string
  website: string
  contact: string
  hours: string
  offerings: string
  policies: string
}

const FIELDS: Array<{ key: keyof ProfileValues; label: string; hint?: string; long?: boolean; max: number; placeholder?: string }> = [
  { key: "name", label: "Business name", max: 120 },
  { key: "description", label: "Description", long: true, max: 1000, placeholder: "What you do, in a sentence or two" },
  { key: "website", label: "Website", max: 300, placeholder: "https://" },
  { key: "contact", label: "Contact information", max: 300, placeholder: "Email or phone customers can use" },
  { key: "hours", label: "Business hours", max: 300, placeholder: "e.g. Mon to Fri, 9am to 5pm ET" },
  {
    key: "offerings",
    label: "Products or services",
    long: true,
    max: 2000,
    hint: "Include prices. The assistant never states a price that isn't written here or in your FAQs.",
  },
  {
    key: "policies",
    label: "Important policies",
    long: true,
    max: 2000,
    hint: "Refunds, shipping, anything customers ask about. The assistant won't promise more than this says.",
  },
]

export function ProfileForm({ initial }: { initial: ProfileValues }) {
  const [values, setValues] = useState(initial)
  const [pending, startTransition] = useTransition()
  const dirty = FIELDS.some(({ key }) => values[key] !== initial[key])
  return (
    <form
      className="grid max-w-2xl gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        startTransition(async () => {
          const result = await saveProfile(values)
          if (result.ok) toast.success("Business profile saved")
          else toast.error(result.error)
        })
      }}
    >
      {FIELDS.map((field) => (
        <div key={field.key} className="grid gap-1.5">
          <Label htmlFor={`profile-${field.key}`}>{field.label}</Label>
          {field.long ? (
            <Textarea
              id={`profile-${field.key}`}
              rows={3}
              maxLength={field.max}
              value={values[field.key]}
              placeholder={field.placeholder}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
            />
          ) : (
            <Input
              id={`profile-${field.key}`}
              maxLength={field.max}
              value={values[field.key]}
              placeholder={field.placeholder}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
            />
          )}
          {field.hint ? <p className="text-xs text-muted-foreground">{field.hint}</p> : null}
        </div>
      ))}
      <div>
        <Button type="submit" disabled={pending || !dirty}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  )
}
