"use client"

import { useSyncExternalStore } from "react"
import { formatRelative, formatRemaining } from "@/lib/format"

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 60_000)
  return () => window.clearInterval(id)
}
const currentMinute = () => Math.floor(Date.now() / 60_000)
const noMinute = () => null

function useMinute(): number | null {
  return useSyncExternalStore(subscribe, currentMinute, noMinute)
}

/** A timestamp in the viewer's own locale and time zone, kept fresh while the page is open. */
export function RelativeTime({ date, className }: { date: Date | string; className?: string }) {
  const minute = useMinute()
  const value = typeof date === "string" ? new Date(date) : date
  return (
    <time dateTime={value.toISOString()} title={minute === null ? undefined : value.toLocaleString()} className={className}>
      {minute === null ? value.toISOString().slice(0, 10) : formatRelative(value, minute * 60_000)}
    </time>
  )
}

export function TimeRemaining({ date, className }: { date: Date | string; className?: string }) {
  const minute = useMinute()
  const value = typeof date === "string" ? new Date(date) : date
  return (
    <time dateTime={value.toISOString()} className={className}>
      {minute === null ? "" : formatRemaining(value, minute * 60_000)}
    </time>
  )
}

export function FullDate({ date, className }: { date: Date | string; className?: string }) {
  const minute = useMinute()
  const value = typeof date === "string" ? new Date(date) : date
  return (
    <time dateTime={value.toISOString()} className={className}>
      {minute === null
        ? value.toISOString().slice(0, 10)
        : value.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
    </time>
  )
}
