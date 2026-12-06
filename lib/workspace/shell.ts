import "server-only"
import { cache } from "react"
import { requireWorkspace } from "@/lib/auth/workspace"
import { getWorkspaceConnection } from "@/lib/instagram/connection-service"
import { connectionHealth } from "@/lib/instagram/health"

/** What every dashboard page needs: the caller's workspace, its Instagram connection and health. */
export const loadShell = cache(async () => {
  const context = await requireWorkspace()
  const connection = await getWorkspaceConnection(context.db, context.workspace.id)
  return { ...context, connection, health: connectionHealth(connection, new Date()) }
})
