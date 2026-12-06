import type { AutomationDefinition, ExecutionMode, MissingRequirement } from "@/lib/automations/schema"

export interface BuilderResource {
  id: string
  name: string
  url: string
}

export interface BuilderPost {
  id: string
  caption: string | null
  thumbnailUrl: string | null
  isReel: boolean
  publishedAt: string
}

export interface BuilderDraft {
  id: string | null
  name: string
  description: string
  instruction: string | null
  templateKey: string | null
  definition: AutomationDefinition
  mode: ExecutionMode
  priority: number
  missing: MissingRequirement[]
}

export interface TemplateCard {
  key: string
  name: string
  summary: string
  icon: "send" | "message-circle-heart" | "bot" | "tag" | "life-buoy"
  asks: string[]
}
