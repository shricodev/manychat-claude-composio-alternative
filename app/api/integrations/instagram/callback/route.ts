import { NextResponse, type NextRequest } from "next/server"
import { after } from "next/server"
import { getWorkspaceContext } from "@/lib/auth/workspace"
import { completeInstagramConnect } from "@/lib/instagram/connection-service"
import { getJobQueue } from "@/lib/jobs/queue"
import { log } from "@/lib/log"

/**
 * Where Composio returns the owner after Instagram authorization. The query string is treated as a
 * hint only: the connection is confirmed against the request this workspace started.
 */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin
  const context = await getWorkspaceContext()
  if (!context) return NextResponse.redirect(new URL("/sign-in", origin))
  const { db, workspace } = context
  const destination = workspace.onboardingCompletedAt ? "/settings" : "/onboarding"
  const params = request.nextUrl.searchParams
  const callbackAccountId = params.get("connected_account_id") ?? params.get("connectedAccountId")

  const outcome = await completeInstagramConnect(db, workspace, callbackAccountId)
  const target = new URL(destination, origin)
  if (outcome.status === "connected") {
    const connectionId = outcome.connection.id
    const queue = getJobQueue()
    // First import of recent history. It never triggers automations.
    after(async () => {
      try {
        await queue.syncConnection(connectionId)
      } catch (error) {
        log.error("sync.initial_failed", { connectionId, message: error instanceof Error ? error.message : String(error) })
      }
    })
    target.searchParams.set("instagram", "connected")
  } else {
    target.searchParams.set("instagram", outcome.status)
  }
  return NextResponse.redirect(target)
}
