"use client"

import { useFormStatus } from "react-dom"
import { Button } from "@/components/ui/button"
import { startDemo } from "@/lib/auth/actions"

function Submit({ variant, size, label }: Pick<React.ComponentProps<typeof Button>, "variant" | "size"> & { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending} className="w-full">
      {pending ? "Preparing the demo…" : label}
    </Button>
  )
}

/** Opens a private demo workspace with a simulated Instagram account. */
export function StartDemoButton({
  variant = "outline",
  size = "lg",
  label = "Explore the demo",
  className,
}: Pick<React.ComponentProps<typeof Button>, "variant" | "size"> & { label?: string; className?: string }) {
  return (
    <form action={startDemo} className={className}>
      <Submit variant={variant} size={size} label={label} />
    </form>
  )
}
