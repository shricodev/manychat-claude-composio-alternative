"use client"

import { Clapperboard, ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/** Instagram media URLs expire; a missing or broken thumbnail falls back to an icon tile. */
export function PostThumb({
  src,
  isReel,
  className,
}: {
  src: string | null
  isReel: boolean
  className?: string
}) {
  const Icon = isReel ? Clapperboard : ImageIcon
  return (
    <span
      className={cn(
        "relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground",
        className
      )}
    >
      <Icon className="size-4" aria-hidden />
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote Instagram URLs expire and must degrade to the icon
        <img
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          onError={(event) => {
            event.currentTarget.style.display = "none"
          }}
        />
      ) : null}
    </span>
  )
}
