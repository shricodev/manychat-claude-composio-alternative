"use client"

import { Pause, Play } from "lucide-react"
import Link from "next/link"
import { useTransition } from "react"
import { toast } from "sonner"
import { setAutomationsPaused } from "@/app/actions/workspace"
import { StatusPill } from "@/components/shared/status-pill"
import { Button } from "@/components/ui/button"

export type AiState = "active" | "paused" | "issue" | "not_connected"

const LABEL: Record<AiState, string> = {
  active: "Assistant active",
  paused: "Assistant paused",
  issue: "Connection needs attention",
  not_connected: "Instagram not connected",
}

/** The global switch. Pausing is enforced on the server before every automated send. */
export function AiStatus({ state }: { state: AiState }) {
  const [pending, startTransition] = useTransition()
  const paused = state === "paused"

  function toggle() {
    startTransition(async () => {
      const result = await setAutomationsPaused(!paused)
      if (!result.ok) toast.error(result.error)
      else toast.success(paused ? "Automations resumed" : "Automations paused. Nothing will be sent automatically.")
    })
  }

  return (
    <div className="flex items-center gap-3">
      <span role="status" aria-live="polite">
        {state === "issue" || state === "not_connected" ? (
          <Link href="/settings#instagram" className="rounded-sm hover:underline focus-visible:outline-2">
            <StatusPill tone={state === "issue" ? "error" : "neutral"}>{LABEL[state]}</StatusPill>
          </Link>
        ) : (
          <StatusPill tone={paused ? "warning" : "ok"}>{LABEL[state]}</StatusPill>
        )}
      </span>
      {state === "active" || state === "paused" ? (
        <Button variant="outline" size="sm" onClick={toggle} disabled={pending} aria-pressed={paused}>
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          <span className="hidden sm:inline">{paused ? "Resume automations" : "Pause all"}</span>
          <span className="sm:hidden">{paused ? "Resume" : "Pause"}</span>
        </Button>
      ) : null}
    </div>
  )
}
