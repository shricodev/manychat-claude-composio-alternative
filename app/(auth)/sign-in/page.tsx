import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"
import { StartDemoButton } from "@/components/demo/start-demo-button"
import { Logo } from "@/components/shared/logo"
import { Skeleton } from "@/components/ui/skeleton"
import { getWorkspaceContext } from "@/lib/auth/workspace"
import { features } from "@/lib/config/env"
import { AuthForms } from "./auth-forms"

export const metadata: Metadata = { title: "Sign in" }

async function Options({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
  await connection()
  const context = await getWorkspaceContext()
  if (context) redirect(context.workspace.onboardingCompletedAt ? "/overview" : "/onboarding")
  const enabled = features()
  const params = await searchParams
  return (
    <div className="grid gap-5">
      {params.error === "confirm" ? (
        <p role="alert" className="text-sm text-destructive">
          That confirmation link has expired or was already used. Sign in, or create your account again.
        </p>
      ) : null}
      {enabled.supabase ? <AuthForms /> : null}
      {enabled.supabase && enabled.demo ? (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}
      {enabled.demo ? (
        <div className="grid gap-2">
          <StartDemoButton variant={enabled.supabase ? "outline" : "default"} />
          <p className="text-center text-xs text-muted-foreground">
            No account needed. The demo uses a simulated Instagram account and never sends anything.
          </p>
        </div>
      ) : null}
      {enabled.demoNeedsSecret ? (
        <p className="text-sm text-muted-foreground">
          Demo mode is switched on, but it stays unavailable until the application administrator sets
          DEMO_SESSION_SECRET for this deployment.
        </p>
      ) : null}
      {!enabled.supabase && !enabled.demo && !enabled.demoNeedsSecret ? (
        <p className="text-sm text-muted-foreground">
          Sign-in isn&apos;t configured for this deployment. The application administrator needs to add Supabase
          credentials, or enable demo mode.
        </p>
      ) : null}
      {!enabled.supabase && enabled.demo ? (
        <p className="text-center text-xs text-muted-foreground">
          Accounts aren&apos;t configured for this deployment, so only the demo is available.
        </p>
      ) : null}
    </div>
  )
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Link href="/" className="inline-flex rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Logo />
        </Link>
        <h1 className="mt-8 text-xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Sign in to manage your Instagram comments and DMs.
        </p>
        <div className="mt-6">
          <Suspense fallback={<Skeleton className="h-56 w-full rounded-xl" />}>
            <Options searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  )
}
