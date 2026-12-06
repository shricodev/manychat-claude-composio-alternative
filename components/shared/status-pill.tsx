import { cn } from "@/lib/utils"

export type Tone = "ok" | "warning" | "error" | "neutral" | "accent"

const DOT: Record<Tone, string> = {
  ok: "bg-success",
  warning: "bg-warning",
  error: "bg-destructive",
  neutral: "bg-muted-foreground/60",
  accent: "bg-primary",
}

/** Status shown as a coloured dot plus words, so meaning never depends on colour alone. */
export function StatusPill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-foreground", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} aria-hidden />
      {children}
    </span>
  )
}
