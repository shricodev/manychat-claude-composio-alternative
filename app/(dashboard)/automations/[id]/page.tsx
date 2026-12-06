import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { AutomationBuilder } from "@/components/automations/builder"
import type { BuilderDraft } from "@/components/automations/types"
import { PageBody } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { TEMPLATE_CARDS, activationNotices, loadBuilderOptions } from "@/lib/automations/builder-data"
import { getAutomation } from "@/lib/automations/service"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Automation" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

async function Editor({ params }: { params: PageProps<"/automations/[id]">["params"] }) {
  const { id } = await params
  const { db, workspace, connection } = await loadShell()
  const automation = UUID.test(id) ? await getAutomation(db, workspace.id, id) : null
  if (!automation) notFound()
  const options = await loadBuilderOptions(db, workspace.id)
  const draft: BuilderDraft = {
    id: automation.id,
    name: automation.name,
    description: automation.description,
    instruction: automation.instruction,
    templateKey: automation.templateKey,
    definition: automation.definition,
    mode: automation.mode,
    priority: automation.priority,
    missing: [],
  }
  return (
    <>
      <AutomationBuilder
        key={`${automation.id}:${automation.version}`}
        initial={draft}
        status={automation.status}
        startInstruction={null}
        selectedPostId={null}
        templates={TEMPLATE_CARDS}
        posts={options.posts}
        resources={options.resources}
        activationNotices={activationNotices(workspace, connection, draft)}
        variant="page"
        doneHref="/automations/:id"
        templateHrefBase="/automations/new?template="
        defaultMode={automation.mode}
      />
      <p className="text-xs text-muted-foreground">
        Version {automation.version}. Earlier versions are kept so past activity still shows what ran.{" "}
        <Button asChild variant="link" size="xs" className="h-auto p-0 text-xs">
          <Link href={`/activity?automation=${automation.id}`}>View this automation&apos;s activity</Link>
        </Button>
      </p>
    </>
  )
}

export default function AutomationPage({ params }: PageProps<"/automations/[id]">) {
  return (
    <PageBody>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <Editor params={params} />
      </Suspense>
    </PageBody>
  )
}
