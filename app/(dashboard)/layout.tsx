import { redirect } from "next/navigation"
import { Suspense } from "react"
import { SimulateDialog } from "@/components/demo/simulate-dialog"
import { AccountMenu } from "@/components/layout/account-menu"
import { AiStatus, type AiState } from "@/components/layout/ai-status"
import { AppSidebar, InboxBadge } from "@/components/layout/app-sidebar"
import { UserMenu } from "@/components/layout/user-menu"
import { ThemeToggle } from "@/components/shared/theme-toggle"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { attentionCount } from "@/lib/inbox/queries"
import { listPostOptions } from "@/lib/instagram/media-queries"
import { loadShell } from "@/lib/workspace/shell"

async function Account() {
  const { connection, health } = await loadShell()
  return (
    <AccountMenu
      account={{
        username: connection?.username ?? null,
        displayName: connection?.displayName ?? null,
        pictureUrl: connection?.profilePictureUrl ?? null,
        statusLabel: health.label,
        statusDescription: health.description,
        tone: health.tone,
        needsReconnect: health.needsReconnect,
        connected: Boolean(connection?.username),
      }}
    />
  )
}

async function Attention() {
  const { db, workspace } = await loadShell()
  return <InboxBadge count={await attentionCount(db, workspace.id)} />
}

async function Footer() {
  const { session, isDemo } = await loadShell()
  return <UserMenu label={isDemo ? "Demo visitor" : (session.email ?? "Your account")} isDemo={isDemo} />
}

async function Status() {
  const { workspace, connection, health } = await loadShell()
  const state: AiState = !connection
    ? "not_connected"
    : !health.operational
      ? "issue"
      : workspace.automationPaused
        ? "paused"
        : "active"
  return <AiStatus state={state} />
}

/** Sends owners who have not finished setting up back to onboarding. */
async function OnboardingGate() {
  const { workspace } = await loadShell()
  if (!workspace.onboardingCompletedAt) redirect("/onboarding")
  return null
}

async function DemoBanner() {
  const { db, workspace, isDemo } = await loadShell()
  if (!isDemo) return null
  const posts = await listPostOptions(db, workspace.id, 12)
  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted/60 px-4 py-2 text-sm"
    >
      <p>
        <span className="font-medium">Demo mode.</span>{" "}
        <span className="text-muted-foreground">
          This Instagram account is simulated. Nothing here is sent to Instagram.
        </span>
      </p>
      <SimulateDialog posts={posts.map(({ id, caption, isReel }) => ({ id, caption, isReel }))} />
    </div>
  )
}

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <AppSidebar
        account={
          <Suspense fallback={<Skeleton className="h-12 w-full rounded-lg" />}>
            <Account />
          </Suspense>
        }
        inboxBadge={
          <Suspense fallback={null}>
            <Attention />
          </Suspense>
        }
        footer={
          <Suspense fallback={<Skeleton className="h-8 w-full rounded-lg" />}>
            <Footer />
          </Suspense>
        }
      />
      <SidebarInset className="min-w-0">
        <Suspense fallback={null}>
          <OnboardingGate />
        </Suspense>
        <Suspense fallback={null}>
          <DemoBanner />
        </Suspense>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger aria-label="Toggle navigation" />
          <Separator orientation="vertical" className="mr-1 h-4!" />
          <div className="ml-auto flex items-center gap-2">
            <Suspense fallback={<Skeleton className="h-7 w-44" />}>
              <Status />
            </Suspense>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
