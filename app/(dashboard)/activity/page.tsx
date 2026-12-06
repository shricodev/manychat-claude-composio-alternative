import { ChevronDown, History } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ActivityFilterBar, type FilterSpec } from "@/components/activity/filters"
import { ACTIVITY_STATUS, ActivityStatusIcon } from "@/components/activity/status"
import { ActivityChart } from "@/components/dashboard/activity-chart"
import { EmptyState } from "@/components/shared/empty-state"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { FullDate, RelativeTime } from "@/components/shared/relative-time"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { ActivityKind, ActivityStatus } from "@/db/schema"
import type { ActivityRow } from "@/db/types"
import { ACTIVITY_PAGE_SIZE, activityTrend, listActivity, overviewMetrics } from "@/lib/activity/queries"
import { listAutomations } from "@/lib/automations/service"
import { humanizeIntent } from "@/lib/format"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Activity" }

const RANGES = [
  { value: "24h", label: "Last 24 hours", days: 1 },
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "30d", label: "Last 30 days", days: 30 },
]

const ACTION_TYPES = [
  { value: "private_comment_reply", label: "Private messages" },
  { value: "public_comment_reply", label: "Public replies" },
  { value: "dm_reply", label: "DM replies" },
  { value: "handoff", label: "Hand-offs" },
  { value: "manual_reply", label: "Your own replies" },
  { value: "sync", label: "Syncing" },
  { value: "connection", label: "Connection" },
]

const KINDS = [
  { value: "comment", label: "Comments" },
  { value: "dm", label: "DMs" },
  { value: "system", label: "Account and settings" },
]

const DIAGNOSTIC_LABELS: Record<string, string> = {
  eventId: "Event",
  executionId: "Execution",
  actionId: "Action",
  composioLogId: "Composio log",
  externalId: "Instagram ID",
  category: "Error category",
}

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined)

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[9rem_1fr] sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm break-words whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

function Entry({ entry }: { entry: ActivityRow }) {
  const status = ACTIVITY_STATUS[entry.status]
  const { detail } = entry
  const diagnostics = Object.entries({
    ...(entry.executionId ? { executionId: entry.executionId } : {}),
    ...(entry.actionId ? { actionId: entry.actionId } : {}),
    ...detail.diagnostics,
  }).filter((pair): pair is [string, string] => Boolean(pair[1]))
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/40 [&::-webkit-details-marker]:hidden">
          <ActivityStatusIcon status={entry.status} className="mt-0.5" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{entry.title}</span>
            <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span>{status.label}</span>
              {entry.automationName ? <span>· {entry.automationName}</span> : null}
              {detail.simulated ? <span>· Simulated</span> : null}
            </span>
          </span>
          <RelativeTime date={entry.createdAt} className="shrink-0 pt-0.5 text-xs text-muted-foreground" />
          <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <dl className="grid gap-2.5 border-t bg-muted/30 px-4 py-3 sm:pl-11">
          {detail.originalText ? (
            <DetailRow label={entry.kind === "dm" ? "Their message" : "Their comment"}>{detail.originalText}</DetailRow>
          ) : null}
          {detail.intent ? <DetailRow label="Recognized as">{humanizeIntent(detail.intent)}</DetailRow> : null}
          {detail.responseText ? (
            <DetailRow label={entry.status === "completed" ? "Reply sent" : "Reply written"}>{detail.responseText}</DetailRow>
          ) : null}
          {detail.summary ? <DetailRow label="Why">{detail.summary}</DetailRow> : null}
          <DetailRow label="Outcome">
            {status.label}
            {detail.simulated ? " (simulated in the demo, nothing reached Instagram)" : ""}
          </DetailRow>
          {detail.failureExplanation ? <DetailRow label="What went wrong">{detail.failureExplanation}</DetailRow> : null}
          {entry.automationId && entry.automationName ? (
            <DetailRow label="Automation">
              <Link href={`/automations/${entry.automationId}`} className="underline underline-offset-4">
                {entry.automationName}
              </Link>
            </DetailRow>
          ) : null}
          <DetailRow label="When">
            <FullDate date={entry.createdAt} />
          </DetailRow>
          {diagnostics.length > 0 ? (
            <DetailRow label="For developers">
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">Show identifiers</summary>
                <ul className="mt-1 grid gap-0.5 font-mono text-xs text-muted-foreground">
                  {diagnostics.map(([key, value]) => (
                    <li key={key} className="break-all">
                      {DIAGNOSTIC_LABELS[key] ?? key}: {value}
                    </li>
                  ))}
                </ul>
              </details>
            </DetailRow>
          ) : null}
        </dl>
      </details>
    </li>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{value.toLocaleString("en")}</dd>
    </div>
  )
}

async function ActivityContent({ searchParams }: { searchParams: PageProps<"/activity">["searchParams"] }) {
  const { db, workspace } = await loadShell()
  const params = await searchParams
  const now = new Date()
  const range = RANGES.find((entry) => entry.value === one(params.range))
  const since = range ? new Date(now.getTime() - range.days * 86_400_000) : undefined
  const statusParam = one(params.status)
  const kindParam = one(params.kind)
  const automationParam = one(params.automation)
  const actionParam = one(params.action)
  const limit = Math.min(Math.max(Number(one(params.show)) || ACTIVITY_PAGE_SIZE, ACTIVITY_PAGE_SIZE), 300)

  const automations = await listAutomations(db, workspace.id)
  const filters = {
    since,
    status: statusParam && statusParam in ACTIVITY_STATUS ? (statusParam as ActivityStatus) : undefined,
    kind: KINDS.some((entry) => entry.value === kindParam) ? (kindParam as ActivityKind) : undefined,
    automationId: automations.find((automation) => automation.id === automationParam)?.id,
    actionType: ACTION_TYPES.find((entry) => entry.value === actionParam)?.value,
  }
  const statsSince = since ?? new Date(now.getTime() - 30 * 86_400_000)
  const trendDays = range?.days === 1 ? 7 : (range?.days ?? 30)
  const [{ items, hasMore }, metrics, trend] = await Promise.all([
    listActivity(db, workspace.id, filters, limit),
    overviewMetrics(db, workspace.id, statsSince),
    activityTrend(db, workspace.id, trendDays, now),
  ])

  const specs: FilterSpec[] = [
    { param: "range", label: "Any time", options: RANGES },
    { param: "automation", label: "All automations", options: automations.map(({ id, name }) => ({ value: id, label: name })) },
    { param: "action", label: "All actions", options: ACTION_TYPES },
    {
      param: "status",
      label: "Any outcome",
      options: Object.entries(ACTIVITY_STATUS).map(([value, entry]) => ({ value, label: entry.label })),
    },
    { param: "kind", label: "Comments and DMs", options: KINDS },
  ]
  const filtered = Object.values(filters).some((value) => value !== undefined)
  const nextQuery = new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) => (typeof value === "string" && key !== "show" ? [[key, value]] : []))
  )
  nextQuery.set("show", String(limit + ACTIVITY_PAGE_SIZE))
  const anyReplies = trend.some((point) => point.replies > 0)

  return (
    <>
      <section aria-label={`Summary, ${range?.label.toLowerCase() ?? "last 30 days"}`} className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="flex flex-col rounded-xl border bg-card">
          <p className="border-b px-4 py-2.5 text-xs font-medium text-muted-foreground">{range?.label ?? "Last 30 days"}</p>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            <Stat label="Comments processed" value={metrics.commentsProcessed} />
            <Stat label="Public replies published" value={metrics.publicReplies} />
            <Stat label="Private messages sent" value={metrics.privateReplies} />
            <Stat label="DMs answered" value={metrics.dmsAnswered} />
            <Stat label="Handed to you" value={metrics.handoffs} />
            <Stat label="Failed or not sent" value={metrics.failedOrSkipped} />
          </dl>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">Replies sent per day</h2>
          <p className="text-xs text-muted-foreground">Public replies, private messages and DM replies that were delivered.</p>
          {anyReplies ? (
            <div className="mt-3">
              <ActivityChart points={trend.map(({ date, replies }) => ({ date, replies }))} />
            </div>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">No replies have been sent in this period yet.</p>
          )}
        </div>
      </section>

      <Suspense fallback={<Skeleton className="h-8 w-full max-w-xl" />}>
        <ActivityFilterBar filters={specs} />
      </Suspense>

      {items.length === 0 ? (
        <EmptyState
          icon={History}
          title={filtered ? "Nothing matches these filters" : "No activity yet"}
          description={
            filtered
              ? "Try a wider time range or clear the filters."
              : "Everything the assistant does, tries or skips is recorded here once your automations start running."
          }
          action={
            filtered ? (
              <Button asChild variant="outline">
                <Link href="/activity">Clear filters</Link>
              </Button>
            ) : (
              <Button asChild>
                <Link href="/automations/new">Create an automation</Link>
              </Button>
            )
          }
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {items.map((entry) => (
            <Entry key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
      {hasMore ? (
        <div className="flex justify-center">
          <Button asChild variant="outline">
            <Link href={`/activity?${nextQuery}`} scroll={false}>
              Show more
            </Link>
          </Button>
        </div>
      ) : null}
    </>
  )
}

export default function ActivityPage({ searchParams }: PageProps<"/activity">) {
  return (
    <PageBody>
      <PageHeader title="Activity" description="Everything the assistant did, tried, skipped or handed to you." />
      <Suspense
        fallback={
          <>
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-96 w-full rounded-xl" />
          </>
        }
      >
        <ActivityContent searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}
