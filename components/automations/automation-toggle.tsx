"use client"

import { useOptimistic, useTransition } from "react"
import { toast } from "sonner"
import { setAutomationActive } from "@/app/actions/automations"
import { Switch } from "@/components/ui/switch"

export function AutomationToggle({ id, name, active }: { id: string; name: string; active: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(active)
  const [pending, startTransition] = useTransition()
  return (
    <Switch
      checked={optimistic}
      disabled={pending}
      aria-label={optimistic ? `Pause ${name}` : `Turn on ${name}`}
      onCheckedChange={(next) =>
        startTransition(async () => {
          setOptimistic(next)
          const result = await setAutomationActive(id, next)
          if (!result.ok) toast.error(result.error)
          else toast.success(next ? `"${name}" is on` : `"${name}" is paused`)
        })
      }
    />
  )
}
