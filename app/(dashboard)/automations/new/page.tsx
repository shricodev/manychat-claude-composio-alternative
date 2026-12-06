import type { Metadata } from "next"
import { Suspense } from "react"
import { AutomationBuilder } from "@/components/automations/builder"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { TEMPLATE_CARDS, activationNotices, draftFromTemplate, loadBuilderOptions } from "@/lib/automations/builder-data"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "New automation" }

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined)

async function Builder({ searchParams }: { searchParams: PageProps<"/automations/new">["searchParams"] }) {
  const { db, workspace, connection, settings } = await loadShell()
  // Test-only is a sandbox mode, never a starting point for a real automation.
  const newMode = settings.defaultMode === "auto" ? "auto" : "review"
  const params = await searchParams
  const options = await loadBuilderOptions(db, workspace.id)
  // A post id from the URL only counts if it is one of this workspace's posts.
  const selectedPostId = options.posts.find((post) => post.id === one(params.post))?.id ?? null
  const template = one(params.template)
  const initial = template ? draftFromTemplate(template, selectedPostId, newMode) : null
  const instruction = one(params.instruction)?.slice(0, 1200) ?? null
  const postQuery = selectedPostId ? `post=${selectedPostId}&` : ""
  return (
    <AutomationBuilder
      key={`${template ?? ""}:${instruction ?? ""}`}
      initial={initial}
      status={null}
      startInstruction={initial ? null : instruction}
      selectedPostId={selectedPostId}
      templates={TEMPLATE_CARDS}
      posts={options.posts}
      resources={options.resources}
      activationNotices={activationNotices(workspace, connection, initial)}
      variant="page"
      doneHref="/automations/:id"
      templateHrefBase={`/automations/new?${postQuery}template=`}
      defaultMode={newMode}
    />
  )
}

export default function NewAutomationPage({ searchParams }: PageProps<"/automations/new">) {
  return (
    <PageBody>
      <PageHeader
        title="New automation"
        description="Describe it in your own words or start from a template. You review everything before it goes live."
      />
      <Suspense fallback={<Skeleton className="h-80 w-full rounded-xl" />}>
        <Builder searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}
