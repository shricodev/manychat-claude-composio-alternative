import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  Info,
  MinusCircle,
  ThumbsUp,
  XCircle,
  type LucideIcon,
} from "lucide-react"
import type { ActivityStatus } from "@/db/schema"
import { cn } from "@/lib/utils"

export const ACTIVITY_STATUS: Record<ActivityStatus, { label: string; icon: LucideIcon; className: string }> = {
  proposed: { label: "Drafted", icon: CircleDashed, className: "text-muted-foreground" },
  approved: { label: "Approved", icon: ThumbsUp, className: "text-muted-foreground" },
  completed: { label: "Sent", icon: CheckCircle2, className: "text-success" },
  failed: { label: "Failed", icon: XCircle, className: "text-destructive" },
  skipped: { label: "Not sent", icon: MinusCircle, className: "text-muted-foreground" },
  needs_attention: { label: "Needs you", icon: AlertTriangle, className: "text-warning" },
  uncertain: { label: "Unconfirmed", icon: CircleHelp, className: "text-warning" },
  info: { label: "Update", icon: Info, className: "text-muted-foreground" },
}

export function ActivityStatusIcon({ status, className }: { status: ActivityStatus; className?: string }) {
  const entry = ACTIVITY_STATUS[status]
  return <entry.icon className={cn("size-4 shrink-0", entry.className, className)} aria-hidden />
}
