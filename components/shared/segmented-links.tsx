import Link from "next/link"
import { cn } from "@/lib/utils"

export interface Segment {
  href: string
  label: string
  active: boolean
}

/** A small set of mutually exclusive views, each a real link so it works with the back button. */
export function SegmentedLinks({ segments, label }: { segments: Segment[]; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex h-8 items-center rounded-lg bg-muted p-0.5 text-sm">
      {segments.map((segment) => (
        <Link
          key={segment.href}
          href={segment.href}
          scroll={false}
          aria-current={segment.active ? "page" : undefined}
          className={cn(
            "inline-flex h-7 items-center rounded-md px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
            segment.active && "bg-background text-foreground shadow-xs"
          )}
        >
          {segment.label}
        </Link>
      ))}
    </nav>
  )
}
