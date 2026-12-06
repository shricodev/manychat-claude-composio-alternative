"use client"

import { Check, Hand, Sparkles } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"
import { runThreadCommand } from "@/app/actions/inbox"
import { Button } from "@/components/ui/button"
import type { ThreadCommand } from "@/lib/inbox/operations"

export function ThreadActions({
  threadKey,
  canTakeOver,
  canResume,
  canResolve,
}: {
  threadKey: string
  canTakeOver: boolean
  canResume: boolean
  canResolve: boolean
}) {
  const [pending, startTransition] = useTransition()
  const run = (command: ThreadCommand, success: string) =>
    startTransition(async () => {
      const result = await runThreadCommand(threadKey, command)
      if (result.ok) toast.success(success)
      else toast.error(result.error)
    })
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {canTakeOver ? (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run("take_over", "You've taken over this conversation")}>
          <Hand aria-hidden />
          Take over
        </Button>
      ) : null}
      {canResume ? (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run("resume_ai", "The assistant is handling this again")}>
          <Sparkles aria-hidden />
          Resume AI
        </Button>
      ) : null}
      {canResolve ? (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => run("resolve", "Marked as resolved")}>
          <Check aria-hidden />
          <span className="hidden sm:inline">Resolve</span>
          <span className="sr-only sm:hidden">Resolve</span>
        </Button>
      ) : null}
    </div>
  )
}
