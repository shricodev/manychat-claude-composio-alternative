import { Plus, Zap } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { AutomationToggle } from "@/components/automations/automation-toggle"
import { EmptyState } from "@/components/shared/empty-state"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { RelativeTime } from "@/components/shared/relative-time"
import { StatusPill } from "@/components/shared/status-pill"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { MODE_LABELS, triggerSummary } from "@/lib/automations/describe"
import { listAutomations } from "@/lib/automations/service"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Automations" }

const STATUS = {
  active: { label: "On", tone: "ok" },
  paused: { label: "Paused", tone: "warning" },
  draft: { label: "Draft", tone: "neutral" },
} as const

function NewButton() {
  return (
    <Button asChild>
      <Link href="/automations/new">
        <Plus aria-hidden />
        New automation
      </Link>
    </Button>
  )
}

async function AutomationList() {
  const { db, workspace } = await loadShell()
  const automations = await listAutomations(db, workspace.id)
  if (automations.length === 0) {
    return (
      <EmptyState
        icon={Zap}
        title="No automations yet"
        description="Create your first automation and start spending less time answering repetitive messages."
        action={<NewButton />}
      />
    )
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Automation</TableHead>
            <TableHead className="hidden md:table-cell">Sending</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Runs</TableHead>
            <TableHead className="hidden lg:table-cell">Last run</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">On or off</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {automations.map((automation) => (
            <TableRow key={automation.id}>
              <TableCell className="max-w-0 whitespace-normal">
                <Link href={`/automations/${automation.id}`} className="font-medium hover:underline">
                  {automation.name}
                </Link>
                <p className="truncate text-xs text-muted-foreground">{triggerSummary(automation.definition)}</p>
              </TableCell>
              <TableCell className="hidden md:table-cell">{MODE_LABELS[automation.mode]}</TableCell>
              <TableCell>
                <StatusPill tone={STATUS[automation.status].tone}>{STATUS[automation.status].label}</StatusPill>
              </TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{automation.executionCount}</TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">
                {automation.lastRunAt ? <RelativeTime date={automation.lastRunAt} /> : "Never"}
              </TableCell>
              <TableCell>
                <AutomationToggle id={automation.id} name={automation.name} active={automation.status === "active"} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export default function AutomationsPage() {
  return (
    <PageBody>
      <PageHeader
        title="Automations"
        description="Rules that decide which comments and messages get a reply, and what it says."
        actions={<NewButton />}
      />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
        <AutomationList />
      </Suspense>
    </PageBody>
  )
}
