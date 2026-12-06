const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** "just now", "5m ago", "3h ago", "2d ago", then a short date. */
export function formatRelative(date: Date, nowMs: number): string {
  const diff = nowMs - date.getTime()
  if (diff < MINUTE) return "just now"
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/** "in 5h", "in 20m" for an upcoming deadline. */
export function formatRemaining(date: Date, nowMs: number): string {
  const diff = date.getTime() - nowMs
  if (diff <= 0) return "now"
  if (diff < HOUR) return `${Math.max(1, Math.floor(diff / MINUTE))}m`
  if (diff < 2 * DAY) return `${Math.floor(diff / HOUR)}h`
  return `${Math.floor(diff / DAY)}d`
}

export function initials(name: string | null | undefined): string {
  const cleaned = (name ?? "").replace(/^@/, "").trim()
  if (!cleaned) return "?"
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : cleaned.slice(0, 2)).toUpperCase()
}

export function clip(text: string | null | undefined, max: number): string {
  const value = (text ?? "").replace(/\s+/g, " ").trim()
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value
}

/** Turns an intent code such as `product_question` into words. */
export function humanizeIntent(intent: string): string {
  const words = intent.replace(/[_-]+/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
