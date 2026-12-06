import { AlertTriangle, History, Link2, Zap } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ActivityStatusIcon } from "@/components/activity/status"
import { AutomationToggle } from "@/components/automations/automation-toggle"
import { ActivityChart } from "@/components/dashboard/activity-chart"
import { QuickCreate } from "@/components/dashboard/quick-create"
import { EmptyState } from "@/components/shared/empty-state"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { RelativeTime } from "@/components/shared/relative-time"
import { SegmentedLinks } from "@/components/shared/segmented-links"
import { StatusPill } from "@/components/shared/status-pill"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DATE_RANGES,
  activityTrend,
  listActivity,
  overviewMetrics,
  parseDateRange,
  rangeStart,
  type DateRange,
} from "@/lib/activity/queries"
import { MODE_LABELS, triggerSummary } from "@/lib/automations/describe"
import { listAutomations } from "@/lib/automations/service"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Overview" }

const RANGE_LABELS: Record<DateRange, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" }

function Tile({ label, value, href }: { label: string; value: number; href?: string }) {
  const body = (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">{value.toLocaleString("en-US")}</dd>
    </>
  )
  return href ? (
    <Link href={href} className="block bg-card p-4 outline-none hover:bg-muted/50 focus-visible:bg-muted/50">
      {body}
    </Link>
  ) : (
    <div className="bg-card p-4">{body}</div>
  )
}

async function OverviewContent({ searchParams }: { searchParams: PageProps<"/overview">["searchParams"] }) {
  const { db, workspace, connection, health } = await loadShell()
  const params = await searchParams
  const range = parseDateRange(typeof params.range === "string" ? params.range : undefined)
  const now = new Date()
  const chartDays = range === "30d" ? 30 : 7
  const [metrics, trend, recent, automations] = await Promise.all([
    overviewMetrics(db, workspace.id, rangeStart(range, now)),
    activityTrend(db, workspace.id, chartDays, now),
    listActivity(db, workspace.id, {}, 8),
    listAutomations(db, workspace.id),
  ])
  const active = automations.filter((automation) => automation.status === "active")
  const repliesInChart = trend.reduce((sum, point) => sum + point.replies, 0)

  return (
    <>
      <PageHeader
        title="Overview"
        description={`What your assistant has done in the last ${RANGE_LABELS[range]}.`}
        actions={
          <SegmentedLinks
            label="Date range"
            segments={(Object.keys(DATE_RANGES) as DateRange[]).map((key) => ({
              href: `/overview?range=${key}`,
              label: RANGE_LABELS[key],
              active: key === range,
            }))}
          />
        }
      />

      {!connection ? (
        <EmptyState
          icon={Link2}
          title="Connect Instagram"
          description="Connect Instagram to start managing your comments and DMs."
          action={
            <Button asChild>
              <Link href="/settings#instagram">Connect Instagram</Link>
            </Button>
          }
        />
      ) : health.tone !== "ok" ? (
        <Alert>
          <AlertTriangle aria-hidden />
          <AlertTitle>{health.label}</AlertTitle>
          <AlertDescription>{health.description}</AlertDescription>
          <AlertAction>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings#instagram">Review connection</Link>
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {workspace.automationPaused ? (
        <Alert>
          <AlertTriangle aria-hidden />
          <AlertTitle>Automations are paused</AlertTitle>
          <AlertDescription>
            New comments and messages still appear in your inbox, but nothing is sent automatically. Resume from the
            top of the page when you&apos;re ready.
          </AlertDescription>
        </Alert>
      ) : null}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Comments processed" value={metrics.commentsProcessed} />
        <Tile label="Public replies sent" value={metrics.publicReplies} />
        <Tile label="Private replies sent" value={metrics.privateReplies} />
        <Tile label="DMs answered" value={metrics.dmsAnswered} />
        <Tile label="Need your attention" value={metrics.needsAttention} href="/inbox?filter=attention" />
        <Tile label="Active automations" value={metrics.activeAutomations} href="/automations" />
      </dl>

      <QuickCreate />

      <div className="grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="recent-activity" className="rounded-xl border bg-card lg:col-span-3">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 id="recent-activity" className="text-sm font-medium">
              Recent activity
            </h2>
            <Button asChild variant="ghost" size="sm">
              <Link href="/activity">View all</Link>
            </Button>
          </div>
          {recent.items.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nothing yet"
              description="Once an automation is on, everything the assistant does or skips shows up here."
              className="m-4"
            />
          ) : (
            <ul className="divide-y">
              {recent.items.map((entry) => (
                <li key={entry.id} className="flex items-start gap-3 px-4 py-2.5">
                  <ActivityStatusIcon status={entry.status} className="mt-0.5" />
                  <p className="min-w-0 flex-1 text-sm">{entry.title}</p>
                  <RelativeTime date={entry.createdAt} className="shrink-0 text-xs text-muted-foreground" />
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-6 lg:col-span-2">
          <section aria-labelledby="active-automations" className="rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 id="active-automations" className="text-sm font-medium">
                Active automations
              </h2>
              <Button asChild variant="ghost" size="sm">
                <Link href="/automations">Manage</Link>
              </Button>
            </div>
            {active.length === 0 ? (
              <EmptyState
                icon={Zap}
                title="No active automations"
                description="Create your first automation and start spending less time answering repetitive messages."
                action={
                  <Button asChild size="sm">
                    <Link href="/automations/new">Create an automation</Link>
                  </Button>
                }
                className="m-4"
              />
            ) : (
              <ul className="divide-y">
                {active.map((automation) => (
                  <li key={automation.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/automations/${automation.id}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {automation.name}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {triggerSummary(automation.definition)} · {MODE_LABELS[automation.mode]} ·{" "}
                        {automation.executionCount} {automation.executionCount === 1 ? "run" : "runs"}
                      </p>
                    </div>
                    <AutomationToggle id={automation.id} name={automation.name} active />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="needs-you" className="rounded-xl border bg-card p-4">
            <h2 id="needs-you" className="text-sm font-medium">
              Waiting on you
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Drafts to approve</dt>
                <dd className="mt-0.5 font-medium">{metrics.draftsAwaiting}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Handed to you ({RANGE_LABELS[range]})</dt>
                <dd className="mt-0.5 font-medium">{metrics.handoffs}</dd>
              </div>
            </dl>
            {metrics.needsAttention > 0 ? (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <Link href="/inbox?filter=attention">Open the attention queue</Link>
              </Button>
            ) : (
              <StatusPill tone="ok" className="mt-3 font-normal text-muted-foreground">
                You&apos;re all caught up
              </StatusPill>
            )}
          </section>
        </div>
      </div>

      <section aria-labelledby="trend" className="rounded-xl border bg-card p-4">
        <h2 id="trend" className="text-sm font-medium">
          Replies sent per day
        </h2>
        <p className="text-xs text-muted-foreground">
          Last {chartDays} days · comment replies, private replies and DMs that were actually delivered
        </p>
        {repliesInChart === 0 ? (
          <p className="mt-6 mb-4 text-center text-sm text-muted-foreground">
            No replies have been sent in this period yet.
          </p>
        ) : (
          <div className="mt-4">
            <ActivityChart points={trend.map(({ date, replies }) => ({ date, replies }))} />
          </div>
        )}
      </section>
    </>
  )
}

function OverviewSkeleton() {
  return (
    <>
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-20 w-full rounded-xl" />
      <Skeleton className="h-44 w-full rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-5">
        <Skeleton className="h-72 rounded-xl lg:col-span-3" />
        <Skeleton className="h-72 rounded-xl lg:col-span-2" />
      </div>
    </>
  )
}

export default function OverviewPage({ searchParams }: PageProps<"/overview">) {
  return (
    <PageBody>
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}
