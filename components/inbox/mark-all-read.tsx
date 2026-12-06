"use client"

import { useEffect, useTransition } from "react"
import { markEverythingRead, runThreadCommand } from "@/app/actions/inbox"
import { Button } from "@/components/ui/button"

export function MarkAllReadButton() {
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={pending}
      onClick={() => startTransition(async () => void (await markEverythingRead()))}
    >
      Mark all read
    </Button>
  )
}

/** Opening an unread thread marks it read. */
export function MarkRead({ threadKey }: { threadKey: string }) {
  useEffect(() => {
    void runThreadCommand(threadKey, "mark_read")
  }, [threadKey])
  return null
}
