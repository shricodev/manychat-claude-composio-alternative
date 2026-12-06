import { AlertTriangle, CheckCircle2, CircleHelp, XCircle } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { AccountActions } from "@/components/settings/account-actions"
import { ConnectionActions } from "@/components/settings/connection-actions"
import { AiPreferences, AutomationLimits } from "@/components/settings/preferences"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { RelativeTime } from "@/components/shared/relative-time"
import { StatusPill } from "@/components/shared/status-pill"
import { UserAvatar } from "@/components/shared/user-avatar"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { env, features } from "@/lib/config/env"
import { capabilityLabels, parseCapabilities, type CapabilityKey, type CapabilityState } from "@/lib/instagram/capabilities"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Settings" }

const CAPABILITY_STATE: Record<CapabilityState, { label: string; icon: typeof CheckCircle2; className: string }> = {
  available: { label: "Working", icon: CheckCircle2, className: "text-success" },
  unverified: { label: "Not confirmed yet", icon: CircleHelp, className: "text-muted-foreground" },
  missing: { label: "No permission", icon: XCircle, className: "text-destructive" },
}

const RESULT_MESSAGES: Record<string, { title: string; body: string }> = {
  unsupported: {
    title: "That's a personal Instagram account",
    body: "Instagram only allows automation for Business and Creator accounts. Switch your account type in Instagram's settings (it's free), then connect again.",
  },
  failed: {
    title: "The connection wasn't completed",
    body: "Instagram didn't confirm the authorization. Nothing was changed. You can try again.",
  },
}

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 border-t pt-6 first:border-t-0 first:pt-0 lg:grid-cols-[16rem_1fr] lg:gap-10">
      <div>
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

async function SettingsContent({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const { db, workspace, settings, connection, health, isDemo, session } = await loadShell()
  const params = await searchParams
  const result = typeof params.instagram === "string" ? RESULT_MESSAGES[params.instagram] : undefined
  const enabled = features()
  const knowledge = await loadKnowledge(db, workspace.id)
  const connected = Boolean(connection && connection.status !== "disconnected" && connection.status !== "pending")
  const capabilities = connection ? parseCapabilities(connection.capabilities) : null
  const syncing = Boolean(
    connection?.syncRequestedAt && (!connection.lastSyncedAt || connection.syncRequestedAt > connection.lastSyncedAt)
  )
  const interval = env().INSTAGRAM_SYNC_INTERVAL_MINUTES

  return (
    <div className="grid gap-6">
      <Section
        id="settings-instagram"
        title="Instagram connection"
        description="The account the assistant reads from and replies as."
      >
        <div className="grid gap-4">
          {result ? (
            <Alert>
              <AlertTriangle aria-hidden />
              <AlertTitle>{result.title}</AlertTitle>
              <AlertDescription>{result.body}</AlertDescription>
            </Alert>
          ) : null}
          <div className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-4 p-4">
              {connected && connection ? (
                <>
                  <UserAvatar name={connection.username} src={connection.profilePictureUrl} className="size-11" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      @{connection.username ?? "instagram"}
                      {isDemo ? <Badge variant="secondary">Simulated account</Badge> : null}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {[connection.displayName, connection.accountType === "BUSINESS" ? "Business account" : connection.accountType ? "Creator account" : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </>
              ) : (
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">No Instagram account is connected.</p>
              )}
              <StatusPill tone={health.tone} className="text-sm">
                {health.label}
              </StatusPill>
            </div>
            {health.state !== "connected" ? (
              <p className="border-t px-4 py-3 text-sm">
                {health.description}
                {connection?.statusReason && health.state !== "not_connected" ? ` ${connection.statusReason}` : ""}
              </p>
            ) : null}
            {capabilities && connected ? (
              <ul className="grid border-t sm:grid-cols-2">
                {(Object.keys(capabilityLabels) as CapabilityKey[]).map((key) => {
                  const state = CAPABILITY_STATE[capabilities[key]]
                  return (
                    <li key={key} className="flex items-center gap-2 px-4 py-2 text-sm">
                      <state.icon className={`size-4 shrink-0 ${state.className}`} aria-hidden />
                      <span className="min-w-0 flex-1">{capabilityLabels[key]}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{state.label}</span>
                    </li>
                  )
                })}
              </ul>
            ) : null}
            {capabilities && connected && Object.values(capabilities).includes("unverified") ? (
              <p className="border-t px-4 py-3 text-xs text-muted-foreground">
                &ldquo;Not confirmed yet&rdquo; means Instagram hasn&apos;t been asked to do this for your account.
                Sending can only be confirmed by a real send, so these update the first time a reply goes out.
              </p>
            ) : null}
            {connected && connection ? (
              <p className="border-t px-4 py-3 text-sm text-muted-foreground">
                {isDemo ? (
                  "This account is simulated, so there is nothing to sync."
                ) : (
                  <>
                    {connection.lastSyncedAt ? (
                      <>
                        Last synced <RelativeTime date={connection.lastSyncedAt} />.
                      </>
                    ) : (
                      "Not synced yet."
                    )}{" "}
                    {enabled.trigger
                      ? `New comments and messages are checked about every ${interval} minute${interval === 1 ? "" : "s"}, so replies are not instant.`
                      : "Background syncing isn't set up for this deployment, so new activity only arrives when you press Sync now. The application administrator needs to configure Trigger.dev."}
                    {connection.lastSyncError ? ` The last sync had a problem: ${connection.lastSyncError}` : ""}
                  </>
                )}
              </p>
            ) : null}
          </div>
          <ConnectionActions
            connected={connected}
            isDemo={isDemo}
            canConnect={isDemo || enabled.composio}
            canSync={!isDemo}
            syncing={syncing}
            emphasizeReconnect={health.needsReconnect}
          />
          {!isDemo && !enabled.composio ? (
            <p className="text-sm text-muted-foreground">
              Instagram connections aren&apos;t set up for this deployment yet. The application administrator needs to
              add a Composio API key.
            </p>
          ) : null}
        </div>
      </Section>

      <Section
        id="settings-ai"
        title="AI preferences"
        description="How the assistant behaves by default. Voice details live in Knowledge."
      >
        <AiPreferences
          key={`${workspace.automationPaused}`}
          settings={settings}
          paused={workspace.automationPaused}
          style={{
            tone: knowledge.voice.tone,
            language: knowledge.voice.language,
            responseLength: knowledge.voice.responseLength,
            emojiUsage: knowledge.voice.emojiUsage,
          }}
        />
        <p className="mt-3 text-xs text-muted-foreground">
          Messages you automate, and the business information you save, are sent to Anthropic&apos;s Claude to write
          replies.{" "}
          <Link href="/knowledge?tab=voice" className="underline underline-offset-4">
            More voice options
          </Link>
        </p>
      </Section>

      <Section
        id="settings-limits"
        title="Automation limits"
        description="Guardrails on what can be sent without you. Turning one off sends those replies to you for approval instead."
      >
        <AutomationLimits settings={settings} />
      </Section>

      <Section id="settings-account" title="Account" description={isDemo ? "You're exploring a demo workspace." : (session.email ?? "Your account")}>
        <AccountActions isDemo={isDemo} />
      </Section>
    </div>
  )
}

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <PageBody>
      <PageHeader title="Settings" />
      <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}
