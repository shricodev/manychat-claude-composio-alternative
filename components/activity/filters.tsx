"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export interface FilterOption {
  value: string
  label: string
}

export interface FilterSpec {
  param: string
  label: string
  options: FilterOption[]
}

/** Every filter is a URL parameter, so a filtered view can be bookmarked and shared. */
export function ActivityFilterBar({ filters }: { filters: FilterSpec[] }) {
  const router = useRouter()
  const params = useSearchParams()
  const active = filters.some((filter) => params.get(filter.param))

  function set(param: string, value: string) {
    const next = new URLSearchParams(params)
    if (value === "any") next.delete(param)
    else next.set(param, value)
    next.delete("show")
    const query = next.toString()
    router.push(query ? `/activity?${query}` : "/activity", { scroll: false })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map((filter) => (
        <Select key={filter.param} value={params.get(filter.param) ?? "any"} onValueChange={(value) => set(filter.param, value)}>
          <SelectTrigger size="sm" aria-label={filter.label} className="w-auto min-w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">{filter.label}</SelectItem>
            {filter.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {active ? (
        <Button variant="ghost" size="sm" onClick={() => router.push("/activity", { scroll: false })}>
          Clear filters
        </Button>
      ) : null}
    </div>
  )
}
