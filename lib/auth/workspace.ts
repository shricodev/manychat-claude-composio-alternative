import "server-only"
import { cache } from "react"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import { getDb, type Database } from "@/db"
import { users, workspaces } from "@/db/schema"
import type { WorkspaceRow } from "@/db/types"
import { parseWorkspaceSettings, type WorkspaceSettings } from "@/lib/workspace/settings"
import { getSession, type Session } from "./session"

export interface WorkspaceContext {
  db: Database
  session: Session
  workspace: WorkspaceRow
  settings: WorkspaceSettings
  isDemo: boolean
}

/**
 * Resolves the caller's own workspace from their session. Every page, action and route goes
 * through this, so a workspace id is never taken from the client.
 */
export const getWorkspaceContext = cache(async (): Promise<WorkspaceContext | null> => {
  const session = await getSession()
  if (!session) return null
  const db = await getDb()
  let [workspace] = await db.select().from(workspaces).where(eq(workspaces.ownerId, session.userId))
  if (!workspace) {
    // A demo workspace only exists once it has been seeded through the demo entry point.
    if (session.isDemo) return null
    await db.insert(users).values({ id: session.userId, email: session.email }).onConflictDoNothing()
    await db.insert(workspaces).values({ ownerId: session.userId, mode: "live" }).onConflictDoNothing()
    ;[workspace] = await db.select().from(workspaces).where(eq(workspaces.ownerId, session.userId))
  }
  if (!workspace) return null
  // A live account can never be handed a demo workspace, or the other way around.
  if ((workspace.mode === "demo") !== session.isDemo) return null
  return {
    db,
    session,
    workspace,
    settings: parseWorkspaceSettings(workspace.settings),
    isDemo: workspace.mode === "demo",
  }
})

export async function requireWorkspace(): Promise<WorkspaceContext> {
  const context = await getWorkspaceContext()
  if (!context) redirect("/sign-in")
  return context
}
