"use client"

import { useRouter } from "next/navigation"
import { StartPanel } from "@/components/automations/start-panel"
import type { TemplateCard } from "@/components/automations/types"

/** Step 4: choosing a template or writing an instruction opens the preview step. */
export function OnboardingAutomationStart({ templates }: { templates: TemplateCard[] }) {
  const router = useRouter()
  return (
    <StartPanel
      templates={templates}
      templateHref={(key) => `/onboarding?step=preview&template=${key}`}
      initialInstruction=""
      error={null}
      pending={false}
      onDescribe={(instruction) => router.push(`/onboarding?step=preview&${new URLSearchParams({ instruction })}`)}
    />
  )
}
