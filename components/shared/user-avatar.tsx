import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { initials } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Instagram picture URLs expire, so the initials fallback is always available. */
export function UserAvatar({
  name,
  src,
  className,
}: {
  name: string | null | undefined
  src?: string | null
  className?: string
}) {
  return (
    <Avatar className={cn("size-8", className)}>
      {src ? <AvatarImage src={src} alt="" /> : null}
      <AvatarFallback className="text-[0.7rem] font-medium">{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
