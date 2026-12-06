import { CheckCircle2, ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { AutomationBuilder } from "@/components/automations/builder"
import { OnboardingAutomationStart } from "@/components/onboarding/automation-start"
import { BusinessStep } from "@/components/onboarding/business-step"
import { ConnectInstagramButton } from "@/components/onboarding/connect-button"
import { InstagramGlyph } from "@/components/shared/instagram-glyph"
import { Logo } from "@/components/shared/logo"
import { StatusPill } from "@/components/shared/status-pill"
import { UserAvatar } from "@/components/shared/user-avatar"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { TEMPLATE_CARDS, activationNotices, draftFromTemplate, loadBuilderOptions } from "@/lib/automations/builder-data"
import { features } from "@/lib/config/env"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { cn } from "@/lib/utils"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Get started" }

const STEPS = ["welcome", "connect", "business", "automation", "preview"] as const
type Step = (typeof STEPS)[number]

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined)

function Progress({ step }: { step: Step }) {
  const index = STEPS.indexOf(step)
  return (
    <div className="flex items-center gap-3" aria-label={`Step ${index + 1} of ${STEPS.length}`} role="img">
      <ol className="flex gap-1.5" aria-hidden>
        {STEPS.map((entry, position) => (
          <li key={entry} className={cn("h-1 w-8 rounded-full bg-muted", position <= index && "bg-primary")} />
        ))}
      </ol>
      <span className="text-xs text-muted-foreground" aria-hidden>
        Step {index + 1} of {STEPS.length}
      </span>
    </div>
  )
}

function StepHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
  )
}

async function Content({ searchParams }: { searchParams: PageProps<"/onboarding">["searchParams"] }) {
  const { db, workspace, connection, health, isDemo } = await loadShell()
  if (workspace.onboardingCompletedAt) redirect("/overview")
  const params = await searchParams
  const requested = one(params.step)
  const result = one(params.instagram)
  const step: Step = STEPS.includes(requested as Step) ? (requested as Step) : result ? "connect" : "welcome"
  const connected = connection?.status === "active"

  if (step === "welcome") {
    return (
      <div className="grid max-w-xl gap-6">
        <Progress step={step} />
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-balance">
            Automatically answer Instagram comments and DMs, in your own voice.
          </h1>
          <p className="mt-3 text-muted-foreground">
            Tell the assistant what to handle in plain language. It replies to the right people, sends the links you
            approve, and hands anything sensitive back to you.
          </p>
        </div>
        <ul className="grid gap-2 text-sm">
          {[
            "Connect your Instagram Business or Creator account",
            "Describe your first automation, or pick a template",
            "Review every reply before anything is sent",
          ].map((line) => (
            <li key={line} className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
        <div>
          <Button asChild size="lg">
            <Link href="/onboarding?step=connect">Get started</Link>
          </Button>
        </div>
      </div>
    )
  }

  if (step === "connect") {
    return (
      <div className="grid max-w-xl gap-6">
        <Progress step={step} />
        <StepHeading
          title="Connect Instagram"
          description="Business and Creator accounts are supported. You approve access on Instagram's own screen, and we never see your password."
        />
        <div className="rounded-xl border bg-card p-5">
          {connected && connection ? (
            <div className="flex items-center gap-4">
              <UserAvatar name={connection.username} src={connection.profilePictureUrl} className="size-12" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  @{connection.username}
                  {isDemo ? <Badge variant="secondary">Simulated account</Badge> : null}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {[connection.displayName, connection.accountType === "BUSINESS" ? "Business account" : "Creator account"]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <StatusPill tone="ok">Connected</StatusPill>
            </div>
          ) : (
            <div className="grid gap-4">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-lg bg-linear-to-tr from-amber-400 via-rose-500 to-fuchsia-600 text-white">
                  <InstagramGlyph className="size-5" />
                </span>
                <div>
                  <p className="font-medium">Instagram</p>
                  <p className="text-sm text-muted-foreground">Read comments and messages, and reply on your behalf.</p>
                </div>
              </div>
              {connection?.status === "unsupported" || result === "unsupported" ? (
                <Alert>
                  <AlertTitle>That&apos;s a personal Instagram account</AlertTitle>
                  <AlertDescription>
                    Instagram only allows automation for Business and Creator accounts. Switch your account type in
                    Instagram under Settings, then Account type and tools (it&apos;s free), and connect again.
                  </AlertDescription>
                </Alert>
              ) : result === "failed" || (connection && !connected && connection.status !== "pending") ? (
                <Alert>
                  <AlertTitle>The connection wasn&apos;t completed</AlertTitle>
                  <AlertDescription>{connection?.statusReason ?? health.description} You can try again.</AlertDescription>
                </Alert>
              ) : null}
              {isDemo ? (
                <ConnectInstagramButton demo label="Connect the demo account" />
              ) : features().composio ? (
                <ConnectInstagramButton />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Instagram connections aren&apos;t set up for this deployment yet. The application administrator needs
                  to add a Composio API key.
                </p>
              )}
            </div>
          )}
        </div>
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden />
          {isDemo
            ? "This is a demo. The account, its posts and its conversations are simulated, and nothing is sent to Instagram."
            : "Access is managed through Composio and can be removed at any time from Settings. Messages you choose to automate are processed by Claude to write replies."}
        </p>
        <div className="flex items-center gap-3">
          <Button asChild size="lg" variant={connected ? "default" : "outline"}>
            <Link href="/onboarding?step=business">{connected ? "Continue" : "Continue without connecting"}</Link>
          </Button>
        </div>
      </div>
    )
  }

  if (step === "business") {
    const knowledge = await loadKnowledge(db, workspace.id)
    return (
      <div className="grid max-w-xl gap-6">
        <Progress step={step} />
        <StepHeading
          title="Tell us about your business"
          description="A few basics so replies are accurate and sound like you."
        />
        <BusinessStep
          defaults={{
            name: knowledge.profile.name,
            offerings: knowledge.profile.offerings,
            website: knowledge.profile.website,
            tone: knowledge.voice.tone,
          }}
          nextHref="/onboarding?step=automation"
        />
      </div>
    )
  }

  if (step === "automation") {
    return (
      <div className="grid max-w-3xl gap-6">
        <Progress step={step} />
        <StepHeading
          title="Choose your first automation"
          description="Describe what you want handled, or start from a template. You can add more later."
        />
        <OnboardingAutomationStart templates={TEMPLATE_CARDS} />
        <div>
          <Button asChild variant="ghost">
            <a href="/onboarding/finish">Skip and go to the dashboard</a>
          </Button>
        </div>
      </div>
    )
  }

  const options = await loadBuilderOptions(db, workspace.id)
  const template = one(params.template)
  const instruction = one(params.instruction)?.slice(0, 1200) ?? null
  const initial = template ? draftFromTemplate(template, null, "review") : null
  if (!initial && !instruction) redirect("/onboarding?step=automation")
  return (
    <div className="grid w-full max-w-5xl gap-6">
      <Progress step={step} />
      <StepHeading
        title="Preview and turn it on"
        description="Check what it will do and try a sample message. It starts in review mode, so every reply waits for your approval until you choose otherwise."
      />
      <AutomationBuilder
        key={`${template ?? ""}:${instruction ?? ""}`}
        initial={initial}
        status={null}
        startInstruction={initial ? null : instruction}
        selectedPostId={null}
        templates={TEMPLATE_CARDS}
        posts={options.posts}
        resources={options.resources}
        activationNotices={activationNotices(workspace, connection, initial)}
        variant="onboarding"
        doneHref="/onboarding/finish"
        templateHrefBase="/onboarding?step=preview&template="
        defaultMode="review"
      />
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/onboarding?step=automation">Choose something else</Link>
        </Button>
      </div>
    </div>
  )
}

export default function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex h-14 items-center border-b px-4 md:px-6">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-center px-4 py-10 md:px-6 md:py-14">
        <Suspense
          fallback={
            <div className="grid w-full max-w-xl gap-6">
              <Skeleton className="h-3 w-48" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full rounded-xl" />
            </div>
          }
        >
          <Content searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  )
}
