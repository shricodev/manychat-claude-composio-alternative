import { summarizeAutomation } from "@/lib/automations/describe"
import type { BuilderDraft, BuilderPost, BuilderResource } from "./types"
import { postLabel } from "./post-picker"

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 px-4 py-2.5 sm:grid-cols-[6.5rem_1fr] sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

/** The plain-language reading of the automation, always in step with the settings below it. */
export function SummaryCard({
  draft,
  posts,
  resources,
}: {
  draft: BuilderDraft
  posts: BuilderPost[]
  resources: BuilderResource[]
}) {
  const summary = summarizeAutomation(draft.definition, draft.mode, {
    resources: new Map(resources.map((resource) => [resource.id, resource.name])),
    posts: new Map(posts.map((post) => [post.id, postLabel(post)])),
  })
  const [first, ...rest] = summary.then
  return (
    <section aria-label="What this automation does" className="rounded-xl border bg-card">
      <dl className="divide-y">
        <Row label="When">{summary.when}</Row>
        <Row label="If">{summary.condition}</Row>
        {summary.exclude ? <Row label="Never">{summary.exclude}</Row> : null}
        <Row label="Then">{first}</Row>
        {rest.map((line) => (
          <Row key={line} label="Also">
            {line}
          </Row>
        ))}
        <Row label="If unsure">{summary.unsure}</Row>
        <Row label="Sending">{summary.mode}</Row>
      </dl>
    </section>
  )
}
