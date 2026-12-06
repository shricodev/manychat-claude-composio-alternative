"use server"

import { and, eq } from "drizzle-orm"
import { refresh } from "next/cache"
import { redirect } from "next/navigation"
import { after } from "next/server"
import {
  activity,
  comments,
  contacts,
  conversations,
  incomingEvents,
  instagramConnections,
  media,
  syncCheckpoints,
  users,
  workspaces,
} from "@/db/schema"
import { recordActivity } from "@/lib/activity/record"
import { signOut } from "@/lib/auth/actions"
import { requireWorkspace } from "@/lib/auth/workspace"
import { features } from "@/lib/config/env"
import {
  ConnectError,
  disconnectInstagram,
  getWorkspaceConnection,
  startInstagramConnect,
} from "@/lib/instagram/connection-service"
import { getJobQueue } from "@/lib/jobs/queue"
import { log } from "@/lib/log"
import { workspaceSettingsSchema } from "@/lib/workspace/settings"
import { done, failed, type ActionResult } from "./result"

/** The global switch. The engine re-reads it immediately before every automated send. */
export async function setAutomationsPaused(paused: boolean): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (workspace.automationPaused === paused) return done
  await db
    .update(workspaces)
    .set({ automationPaused: paused, pausedAt: paused ? new Date() : null })
    .where(eq(workspaces.id, workspace.id))
  await recordActivity(db, {
    workspaceId: workspace.id,
    title: paused
      ? "You paused all automations. Nothing will be sent automatically until you resume"
      : "You resumed automations. Messages received while paused were not replied to",
    status: "info",
    kind: "system",
    detail: {},
  })
  refresh()
  return done
}

export async function saveWorkspaceSettings(input: unknown): Promise<ActionResult> {
  const { db, workspace, settings } = await requireWorkspace()
  const parsed = workspaceSettingsSchema.partial().safeParse(input)
  if (!parsed.success) return failed("Those settings aren't valid. Check the values and try again.")
  await db
    .update(workspaces)
    .set({ settings: { ...settings, ...parsed.data } })
    .where(eq(workspaces.id, workspace.id))
  refresh()
  return done
}

export async function completeOnboarding(): Promise<void> {
  const { db, workspace } = await requireWorkspace()
  if (!workspace.onboardingCompletedAt) {
    await db.update(workspaces).set({ onboardingCompletedAt: new Date() }).where(eq(workspaces.id, workspace.id))
  }
  redirect("/overview")
}

/** Sends the owner to Instagram's authorization screen through a Composio connect link. */
export async function connectInstagram(): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  if (!features().composio) {
    return failed("Instagram connections aren't set up for this deployment yet. Ask the application administrator to add a Composio API key.")
  }
  let url: string
  try {
    url = await startInstagramConnect(db, workspace)
  } catch (error) {
    if (error instanceof ConnectError) return failed(error.message)
    log.error("connect.start_failed", { workspaceId: workspace.id, message: error instanceof Error ? error.message : String(error) })
    return failed("We couldn't start the Instagram connection. Please try again in a moment.")
  }
  redirect(url)
}

/** The demo's stand-in for connecting: switches the simulated account back on. */
export async function connectDemoAccount(): Promise<ActionResult> {
  const { db, workspace, isDemo } = await requireWorkspace()
  if (!isDemo) return failed("This is only available in the demo.")
  await db
    .update(instagramConnections)
    .set({ status: "active", statusReason: null })
    .where(and(eq(instagramConnections.workspaceId, workspace.id), eq(instagramConnections.provider, "demo")))
  refresh()
  return done
}

export async function disconnectInstagramAccount(): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  await disconnectInstagram(db, workspace)
  refresh()
  return done
}

/** Queues a sync and returns immediately; the page shows progress from the connection row. */
export async function requestSync(): Promise<ActionResult> {
  const { db, workspace, isDemo } = await requireWorkspace()
  if (isDemo) return failed("The demo account is simulated, so there is nothing to sync.")
  const connection = await getWorkspaceConnection(db, workspace.id)
  if (!connection || connection.status !== "active") {
    return failed("Connect Instagram before syncing.")
  }
  await db
    .update(instagramConnections)
    .set({ syncRequestedAt: new Date() })
    .where(eq(instagramConnections.id, connection.id))
  const queue = getJobQueue()
  after(async () => {
    try {
      await queue.syncConnection(connection.id)
    } catch (error) {
      log.error("sync.enqueue_failed", { connectionId: connection.id, message: error instanceof Error ? error.message : String(error) })
      await db.update(instagramConnections).set({ syncRequestedAt: null }).where(eq(instagramConnections.id, connection.id))
    }
  })
  refresh()
  return done
}

/**
 * Removes everything imported from Instagram and the history built on it. Automations, knowledge
 * and the connection stay; the next sync imports recent history again without acting on it.
 */
export async function deleteSyncedData(): Promise<ActionResult> {
  const { db, workspace } = await requireWorkspace()
  await db.delete(incomingEvents).where(eq(incomingEvents.workspaceId, workspace.id))
  await db.delete(conversations).where(eq(conversations.workspaceId, workspace.id))
  await db.delete(comments).where(eq(comments.workspaceId, workspace.id))
  await db.delete(media).where(eq(media.workspaceId, workspace.id))
  await db.delete(contacts).where(eq(contacts.workspaceId, workspace.id))
  await db.delete(activity).where(eq(activity.workspaceId, workspace.id))
  const connections = await db
    .select({ id: instagramConnections.id })
    .from(instagramConnections)
    .where(eq(instagramConnections.workspaceId, workspace.id))
  for (const connection of connections) {
    await db.delete(syncCheckpoints).where(eq(syncCheckpoints.connectionId, connection.id))
    await db
      .update(instagramConnections)
      .set({ initialSyncCompletedAt: null, lastSyncedAt: null, lastSyncError: null })
      .where(eq(instagramConnections.id, connection.id))
  }
  await recordActivity(db, {
    workspaceId: workspace.id,
    title: "You deleted the comments, messages and history imported from Instagram",
    status: "info",
    kind: "system",
    detail: {},
  })
  refresh()
  return done
}

/** Deletes the workspace and everything in it, removes the Instagram authorization, and signs out. */
export async function deleteAccount(): Promise<void> {
  const { db, workspace, session } = await requireWorkspace()
  await disconnectInstagram(db, workspace)
  await db.delete(workspaces).where(eq(workspaces.id, workspace.id))
  await db.delete(users).where(eq(users.id, session.userId))
  log.info("account.deleted", { workspaceId: workspace.id })
  await signOut()
}
