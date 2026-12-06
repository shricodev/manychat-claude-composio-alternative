"use client"

import { useState, useTransition } from "react"
import { connectDemoAccount, connectInstagram } from "@/app/actions/workspace"
import { Button } from "@/components/ui/button"

/** Starts Instagram authorization. On success the browser leaves for Instagram's own screen. */
export function ConnectInstagramButton({
  label = "Connect Instagram",
  demo = false,
  variant = "default",
  size = "lg",
}: {
  label?: string
  demo?: boolean
} & Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="grid gap-2">
      <Button
        size={size}
        variant={variant}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null)
            const result = demo ? await connectDemoAccount() : await connectInstagram()
            if (result && !result.ok) setError(result.error)
          })
        }
      >
        {pending ? (demo ? "Connecting…" : "Opening Instagram…") : label}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
