"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { saveOnboardingBusiness } from "@/app/actions/onboarding"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

export const TONES = [
  { value: "friendly", label: "Friendly" },
  { value: "casual", label: "Casual" },
  { value: "professional", label: "Professional" },
  { value: "enthusiastic", label: "Enthusiastic" },
  { value: "minimal", label: "Minimal" },
] as const

export interface BusinessDefaults {
  name: string
  offerings: string
  website: string
  tone: (typeof TONES)[number]["value"]
}

export function BusinessStep({ defaults, nextHref }: { defaults: BusinessDefaults; nextHref: string }) {
  const router = useRouter()
  const [values, setValues] = useState(defaults)
  const [pending, startTransition] = useTransition()
  const set = <K extends keyof BusinessDefaults>(key: K, value: BusinessDefaults[K]) =>
    setValues((current) => ({ ...current, [key]: value }))

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        startTransition(async () => {
          const result = await saveOnboardingBusiness(values)
          if (!result.ok) toast.error(result.error)
          else router.push(nextHref)
        })
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="business-name">Business or creator name</Label>
        <Input id="business-name" value={values.name} maxLength={120} onChange={(event) => set("name", event.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="business-offerings">What you offer</Label>
        <Textarea
          id="business-offerings"
          rows={3}
          maxLength={2000}
          value={values.offerings}
          placeholder="e.g. Notion templates for freelancers. A free starter template and a $29 bundle."
          onChange={(event) => set("offerings", event.target.value)}
        />
        <p className="text-xs text-muted-foreground">The assistant only states facts you give it, like prices.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="business-tone">How you like to sound</Label>
          <Select value={values.tone} onValueChange={(tone) => set("tone", tone as BusinessDefaults["tone"])}>
            <SelectTrigger id="business-tone" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TONES.map((tone) => (
                <SelectItem key={tone.value} value={tone.value}>
                  {tone.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="business-website">Website or product link</Label>
          <Input
            id="business-website"
            value={values.website}
            maxLength={300}
            placeholder="Optional"
            inputMode="url"
            onChange={(event) => set("website", event.target.value)}
          />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : "Continue"}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link href={nextHref}>Skip for now</Link>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Everything here can be changed later under Knowledge.</p>
    </form>
  )
}
